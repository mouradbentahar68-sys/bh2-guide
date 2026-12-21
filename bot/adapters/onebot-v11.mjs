/**
 * OneBot v11 正向 WebSocket 适配器（零第三方依赖，使用 Node 内置 WebSocket）。
 * 兼容 NapCat / LLOneBot / Lagrange.OneBot 等主流 QQ 机器人客户端。
 */

function unescapeCq(str) {
  return String(str || '')
    .replace(/&#91;/g, '[')
    .replace(/&#93;/g, ']')
    .replace(/&#44;/g, ',')
    .replace(/&amp;/g, '&');
}

export function extractOneBotMessage(event) {
  const selfId = String(event.self_id ?? '');
  if (Array.isArray(event.message)) {
    let mentioned = false;
    const parts = [];
    for (const seg of event.message) {
      if (seg?.type === 'at' && selfId && String(seg.data?.qq) === selfId) {
        mentioned = true;
      } else if (seg?.type === 'text') {
        parts.push(seg.data?.text || '');
      }
    }
    return { text: parts.join('').trim(), mentioned };
  }

  const raw = String(event.raw_message ?? event.message ?? '');
  const mentioned = Boolean(selfId && raw.includes(`[CQ:at,qq=${selfId}`));
  const text = unescapeCq(raw.replace(/\[CQ:[^\]]+\]/g, '')).trim();
  return { text, mentioned };
}

export function startOneBotAdapter({ assistant, config }) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('当前 Node.js 版本不支持内置 WebSocket，请使用 Node.js 22 或更高版本。');
  }

  const allowedGroups = new Set((config.botAllowedGroups || []).map(String));
  let reconnectDelay = 2000;
  let closedByUser = false;
  let ws = null;

  function buildWsUrl() {
    const url = new URL(config.onebotWsUrl);
    if (config.onebotAccessToken && !url.searchParams.has('access_token')) {
      url.searchParams.set('access_token', config.onebotAccessToken);
    }
    return url.toString();
  }

  function connect() {
    if (closedByUser) return;
    const targetUrl = buildWsUrl();
    const safeLogUrl = config.onebotWsUrl;
    console.log(`[OneBot] 正在连接 ${safeLogUrl} ...`);

    ws = new WebSocket(targetUrl);

    ws.addEventListener('open', () => {
      reconnectDelay = 2000;
      console.log(`[OneBot] 已连接 (${safeLogUrl})${allowedGroups.size ? `，白名单群数：${allowedGroups.size}` : '，未限制群白名单'}`);
    });

    ws.addEventListener('message', ev => {
      let payload;
      try {
        payload = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      } catch {
        return;
      }

      if (payload?.post_type !== 'message') return;
      const isGroup = payload.message_type === 'group';
      const isPrivate = payload.message_type === 'private';
      if (!isGroup && !isPrivate) return;

      const groupId = isGroup ? String(payload.group_id ?? '') : '';
      const userId = String(payload.user_id ?? '');

      if (isGroup && allowedGroups.size > 0 && !allowedGroups.has(groupId)) {
        return;
      }

      const { text, mentioned } = extractOneBotMessage(payload);
      if (!text && !mentioned) return;

      const reply = assistant.handleMessage(text, {
        mentioned: isPrivate ? true : mentioned,
        userId,
        groupId,
        adapter: 'onebot',
      });
      if (!reply) return;

      const action = isGroup ? 'send_group_msg' : 'send_private_msg';
      const params = isGroup
        ? { group_id: payload.group_id, message: reply }
        : { user_id: payload.user_id, message: reply };

      try {
        ws.send(JSON.stringify({
          action,
          params,
          echo: `bh2-${Date.now()}`,
        }));
      } catch (err) {
        console.error('[OneBot] 发送消息失败:', err.message);
      }
    });

    ws.addEventListener('close', () => {
      if (closedByUser) return;
      console.warn(`[OneBot] 连接断开，${reconnectDelay / 1000}s 后重连...`);
      setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 30000);
    });

    ws.addEventListener('error', err => {
      console.error('[OneBot] 连接异常:', err?.message || 'WebSocket error');
    });
  }

  connect();

  return {
    close() {
      closedByUser = true;
      if (ws) ws.close();
    },
  };
}
