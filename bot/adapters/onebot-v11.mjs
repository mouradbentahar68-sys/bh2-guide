/**
 * OneBot v11 正向 WebSocket 适配器（零第三方依赖，使用 Node 内置 WebSocket）。
 * 兼容 NapCat / LLOneBot / Lagrange.OneBot / Waylay 等主流 QQ 机器人协议端。
 * 支持收发图片、引用消息取图及群主/管理员角色鉴权。
 */
import { isAdminCandidateText, parseRuleCommand } from '../../core/custom-rules.mjs';

function unescapeCq(str) {
  return String(str || '')
    .replace(/&#91;/g, '[')
    .replace(/&#93;/g, ']')
    .replace(/&#44;/g, ',')
    .replace(/&amp;/g, '&');
}

function parseCqParams(paramStr) {
  const out = {};
  for (const part of String(paramStr || '').split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = unescapeCq(part.slice(eq + 1).trim());
    out[k] = v;
  }
  return out;
}

export function extractOneBotMessage(event) {
  const selfId = String(event?.self_id ?? '');
  const senderRole = String(event?.sender?.role || '').toLowerCase();

  if (Array.isArray(event?.message)) {
    let mentioned = false;
    let replyMessageId = '';
    const parts = [];
    const images = [];

    for (const seg of event.message) {
      if (!seg) continue;
      if (seg.type === 'at' && selfId && String(seg.data?.qq) === selfId) {
        mentioned = true;
      } else if (seg.type === 'text') {
        parts.push(seg.data?.text || '');
      } else if (seg.type === 'image') {
        const url = String(seg.data?.url || '');
        const file = String(seg.data?.file || '');
        if (url || file) images.push({ url, file });
      } else if (seg.type === 'reply' && seg.data?.id !== undefined) {
        replyMessageId = String(seg.data.id);
      }
    }
    return {
      text: parts.join('').trim(),
      mentioned,
      images,
      replyMessageId,
      senderRole,
    };
  }

  const raw = String(event?.raw_message ?? event?.message ?? '');
  const mentioned = Boolean(selfId && raw.includes(`[CQ:at,qq=${selfId}`));
  const images = [];
  let replyMessageId = '';

  for (const m of raw.matchAll(/\[CQ:([a-zA-Z0-9_]+),([^\]]*)\]/g)) {
    const type = m[1];
    const params = parseCqParams(m[2]);
    if (type === 'image' && (params.url || params.file)) {
      images.push({ url: params.url || '', file: params.file || '' });
    } else if (type === 'reply' && params.id) {
      replyMessageId = String(params.id);
    }
  }

  const text = unescapeCq(raw.replace(/\[CQ:[^\]]+\]/g, '')).trim();
  return {
    text,
    mentioned,
    images,
    replyMessageId,
    senderRole,
  };
}

export function buildOneBotReplySegments(reply) {
  if (!reply) return null;
  const images = Array.isArray(reply.images) ? reply.images : [];
  if (images.length === 0) {
    return reply.text || null;
  }

  const segments = [];
  for (const img of images) {
    const file = img.base64 ? `base64://${img.base64}` : img.url;
    if (file) {
      segments.push({ type: 'image', data: { file } });
    }
  }
  if (reply.text) {
    segments.push({ type: 'text', data: { text: (segments.length ? '\n' : '') + reply.text } });
  }
  return segments.length ? segments : null;
}

export function startOneBotAdapter({ assistant, config }) {
  if (typeof WebSocket === 'undefined') {
    throw new Error('当前 Node.js 版本不支持内置 WebSocket，请使用 Node.js 22 或更高版本。');
  }

  const allowedGroups = new Set((config.botAllowedGroups || []).map(String));
  let reconnectDelay = 2000;
  let closedByUser = false;
  let ws = null;
  let echoSeq = 0;
  const pendingRpc = new Map();

  function buildWsUrl() {
    const url = new URL(config.onebotWsUrl);
    if (config.onebotAccessToken && !url.searchParams.has('access_token')) {
      url.searchParams.set('access_token', config.onebotAccessToken);
    }
    return url.toString();
  }

  function callApi(action, params, timeoutMs = 4000) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve(null);
    }
    const echo = `bh2-rpc-${Date.now()}-${++echoSeq}`;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingRpc.delete(echo);
        resolve(null);
      }, timeoutMs);

      pendingRpc.set(echo, data => {
        clearTimeout(timer);
        resolve(data);
      });

      try {
        ws.send(JSON.stringify({ action, params, echo }));
      } catch {
        clearTimeout(timer);
        pendingRpc.delete(echo);
        resolve(null);
      }
    });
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

    ws.addEventListener('message', async ev => {
      let payload;
      try {
        payload = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      } catch {
        return;
      }

      if (payload?.echo && pendingRpc.has(payload.echo)) {
        const handler = pendingRpc.get(payload.echo);
        pendingRpc.delete(payload.echo);
        handler(payload?.status === 'ok' || payload?.retcode === 0 ? payload.data : null);
        return;
      }

      if (payload?.post_type !== 'message') return;
      const isGroup = payload.message_type === 'group';
      const isPrivate = payload.message_type === 'private';
      if (!isGroup && !isPrivate) return;

      const groupId = isGroup ? String(payload.group_id ?? '') : '';
      const userId = String(payload.user_id ?? '');
      if (payload.self_id && userId === String(payload.self_id)) return;

      if (isGroup && allowedGroups.size > 0 && !allowedGroups.has(groupId)) {
        return;
      }

      const extracted = extractOneBotMessage(payload);
      const { text, mentioned, replyMessageId } = extracted;
      let { images, senderRole } = extracted;
      if (!text && !mentioned) return;

      // 若是训练/管理相关指令，自动向协议端确认群成员真实权限（群主/管理员）及引用回复中的图片
      if (isGroup && isAdminCandidateText(text) && senderRole !== 'owner' && senderRole !== 'admin') {
        const memberInfo = await callApi('get_group_member_info', {
          group_id: payload.group_id,
          user_id: payload.user_id,
        });
        if (memberInfo?.role) {
          senderRole = String(memberInfo.role).toLowerCase();
        }
      }

      if (images.length === 0 && replyMessageId) {
        const parsedCmd = parseRuleCommand(text.replace(/^[/#]/, '').trim());
        if (parsedCmd?.action === 'upsert') {
          const quotedMsg = await callApi('get_msg', { message_id: replyMessageId });
          if (quotedMsg) {
            const quotedExtracted = extractOneBotMessage(quotedMsg);
            if (quotedExtracted.images.length > 0) {
              images = quotedExtracted.images;
            }
          }
        }
      }

      let reply;
      try {
        reply = await assistant.handleMessage(text, {
          mentioned: isPrivate ? true : mentioned,
          userId,
          groupId,
          senderRole,
          images,
          adapter: 'onebot',
        });
      } catch (err) {
        console.error('[OneBot] 处理消息出错:', err.message);
        return;
      }

      const message = buildOneBotReplySegments(reply);
      if (!message) return;

      const action = isGroup ? 'send_group_msg' : 'send_private_msg';
      const params = isGroup
        ? { group_id: payload.group_id, message }
        : { user_id: payload.user_id, message };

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
      for (const [, resolveFn] of pendingRpc) resolveFn(null);
      pendingRpc.clear();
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
