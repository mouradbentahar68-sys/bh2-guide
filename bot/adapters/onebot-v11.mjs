/**
 * OneBot v11 正向 WebSocket 适配器（零第三方依赖，使用 Node 内置 WebSocket）。
 * 兼容 NapCat / LLOneBot / Lagrange.OneBot / Waylay 等主流 QQ 机器人协议端。
 * 支持收发图片、引用消息取图、群成员变动通知（入群欢迎/退群/踢人）、禁言操作及群管理鉴权。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isAdminCandidateText, parseRuleCommand } from '../../core/custom-rules.mjs';
import { isImageSearchTrigger } from '../../core/icon-search.mjs';

const LARGE_PNG_BASE64_THRESHOLD = 355_000; // 约 260KB 以上的本地大图自动转高画质 JPG 瘦身

function shrinkLargePngBase64(b64) {
  if (
    process.platform !== 'darwin' ||
    typeof b64 !== 'string' ||
    b64.length < LARGE_PNG_BASE64_THRESHOLD ||
    !b64.startsWith('iVBORw0KGgo')
  ) {
    return b64;
  }
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tmpIn = path.join(os.tmpdir(), `bh2-ob-in-${stamp}.png`);
  const tmpOut = path.join(os.tmpdir(), `bh2-ob-out-${stamp}.jpg`);
  try {
    const raw = Buffer.from(b64, 'base64');
    fs.writeFileSync(tmpIn, raw);
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', tmpIn, '--out', tmpOut], {
      stdio: 'ignore',
      timeout: 6000,
    });
    const jpg = fs.readFileSync(tmpOut);
    if (jpg.length > 0 && jpg.length < raw.length * 0.85) {
      return jpg.toString('base64');
    }
  } catch {
    // 转码失败时原样回退
  } finally {
    try { fs.rmSync(tmpIn, { force: true }); } catch {}
    try { fs.rmSync(tmpOut, { force: true }); } catch {}
  }
  return b64;
}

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
  const senderName = String(event?.sender?.card || event?.sender?.nickname || '').trim();

  if (Array.isArray(event?.message)) {
    let mentioned = false;
    let atAll = false;
    let replyMessageId = '';
    const parts = [];
    const images = [];
    const atUsers = [];

    for (const seg of event.message) {
      if (!seg) continue;
      if (seg.type === 'at') {
        const qq = String(seg.data?.qq ?? '');
        if (selfId && qq === selfId) {
          mentioned = true;
        } else if (qq === 'all') {
          atAll = true;
        } else if (qq) {
          atUsers.push(qq);
        }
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
      atAll,
      images,
      atUsers,
      replyMessageId,
      senderRole,
      senderName,
    };
  }

  const raw = String(event?.raw_message ?? event?.message ?? '');
  let mentioned = false;
  let atAll = false;
  const images = [];
  const atUsers = [];
  let replyMessageId = '';

  for (const m of raw.matchAll(/\[CQ:([a-zA-Z0-9_]+),([^\]]*)\]/g)) {
    const type = m[1];
    const params = parseCqParams(m[2]);
    if (type === 'at' && params.qq) {
      if (selfId && String(params.qq) === selfId) mentioned = true;
      else if (params.qq === 'all') atAll = true;
      else atUsers.push(String(params.qq));
    } else if (type === 'image' && (params.url || params.file)) {
      images.push({ url: params.url || '', file: params.file || '' });
    } else if (type === 'reply' && params.id) {
      replyMessageId = String(params.id);
    }
  }

  const text = unescapeCq(raw.replace(/\[CQ:[^\]]+\]/g, '')).trim();
  return {
    text,
    mentioned,
    atAll,
    images,
    atUsers,
    replyMessageId,
    senderRole,
    senderName,
  };
}

export function buildOneBotReplySegments(reply) {
  if (!reply) return null;
  if (Array.isArray(reply.segments) && reply.segments.length > 0) {
    return reply.segments;
  }
  const images = Array.isArray(reply.images) ? reply.images : [];
  if (images.length === 0) {
    return reply.text || null;
  }

  const segments = [];
  for (const img of images) {
    const file = img.base64 ? `base64://${shrinkLargePngBase64(img.base64)}` : img.url;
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
  const delayMinMs = Math.max(0, Number(config.botSendDelayMinMs ?? 900));
  const delayMaxMs = Math.max(delayMinMs, Number(config.botSendDelayMaxMs ?? 1700));
  const maxPerMin = Math.max(1, Number(config.botGroupMaxPerMin ?? 10));
  const MAX_GROUP_QUEUE_BACKLOG = 15;

  let reconnectDelay = 2000;
  let closedByUser = false;
  let ws = null;
  let echoSeq = 0;
  let warmTimer = null;
  const pendingRpc = new Map();
  // 本地缓存群成员昵称与群名片（groupId:userId -> { nickname, card }），确保成员退群或被踢后仍能拿到准确昵称
  const memberDirectory = new Map();
  // 同群外发温和限流队列（groupId -> { queue: Array, running: boolean, sentAt: number[] }）
  const groupSendState = new Map();

  function buildWsUrl() {
    const url = new URL(config.onebotWsUrl);
    if (config.onebotAccessToken && !url.searchParams.has('access_token')) {
      url.searchParams.set('access_token', config.onebotAccessToken);
    }
    return url.toString();
  }

  function callApi(action, params, timeoutMs = 4000) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, data: null });
    }
    const echo = `bh2-rpc-${Date.now()}-${++echoSeq}`;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingRpc.delete(echo);
        resolve({ ok: false, data: null });
      }, timeoutMs);

      pendingRpc.set(echo, resp => {
        clearTimeout(timer);
        const ok = resp?.status === 'ok' || resp?.retcode === 0;
        resolve({ ok, data: ok ? resp.data : null, resp });
      });

      try {
        ws.send(JSON.stringify({ action, params, echo }));
      } catch {
        clearTimeout(timer);
        pendingRpc.delete(echo);
        resolve({ ok: false, data: null });
      }
    });
  }

  function randomSendDelayMs() {
    if (delayMaxMs <= 0) return 0;
    return delayMinMs + Math.floor(Math.random() * (delayMaxMs - delayMinMs + 1));
  }

  async function drainGroupQueue(gid) {
    const st = groupSendState.get(gid);
    if (!st || st.running) return;
    st.running = true;
    try {
      while (st.queue.length > 0 && !closedByUser) {
        // 1. 拟人随机回复延迟抖动
        const jitter = randomSendDelayMs();
        if (jitter > 0) {
          await new Promise(r => setTimeout(r, jitter));
        }

        // 2. 同群每分钟最多 maxPerMin 条滑动窗口保护
        const now = Date.now();
        st.sentAt = st.sentAt.filter(ts => now - ts < 60_000);
        if (st.sentAt.length >= maxPerMin) {
          const waitWindowMs = Math.max(200, 60_050 - (now - st.sentAt[0]));
          await new Promise(r => setTimeout(r, waitWindowMs));
          continue;
        }

        const nextMsg = st.queue.shift();
        if (!ws || ws.readyState !== WebSocket.OPEN) continue;
        try {
          ws.send(JSON.stringify({
            action: 'send_group_msg',
            params: { group_id: Number(gid) || gid, message: nextMsg },
            echo: `bh2-g-${Date.now()}`,
          }));
          st.sentAt.push(Date.now());
        } catch (err) {
          console.error('[OneBot] 发送群消息失败:', err.message);
        }
      }
    } finally {
      st.running = false;
    }
  }

  function sendGroupMessage(groupId, message) {
    if (!message) return;
    const gid = String(groupId || '');
    if (!gid) return;
    let st = groupSendState.get(gid);
    if (!st) {
      st = { queue: [], running: false, sentAt: [] };
      groupSendState.set(gid, st);
    }
    if (st.queue.length >= MAX_GROUP_QUEUE_BACKLOG) {
      console.warn(`[OneBot] 群 ${gid} 外发队列已满（${MAX_GROUP_QUEUE_BACKLOG}），丢弃溢出消息以防刷屏风控`);
      return;
    }
    st.queue.push(message);
    drainGroupQueue(gid).catch(() => {});
  }

  function rememberMember(groupId, userId, { nickname = '', card = '' } = {}) {
    const gid = String(groupId || '');
    const uid = String(userId || '');
    if (!gid || !uid || uid === '0') return;
    const key = `${gid}:${uid}`;
    const prev = memberDirectory.get(key) || { nickname: '', card: '' };
    memberDirectory.set(key, {
      nickname: String(nickname || prev.nickname || '').trim(),
      card: String(card || prev.card || '').trim(),
    });
  }

  async function warmAllGroupMembers() {
    const gRes = await callApi('get_group_list', {}, 6000);
    if (!gRes.ok || !Array.isArray(gRes.data)) return;
    for (const g of gRes.data) {
      const gid = String(g?.group_id ?? '');
      if (!gid || (allowedGroups.size > 0 && !allowedGroups.has(gid))) continue;
      const mRes = await callApi('get_group_member_list', { group_id: Number(gid) || gid }, 8000);
      if (mRes.ok && Array.isArray(mRes.data)) {
        for (const m of mRes.data) {
          rememberMember(gid, m?.user_id, { nickname: m?.nickname, card: m?.card });
        }
      }
    }
  }

  async function resolveUserName(groupId, userId, { preferCard = false, fresh = false } = {}) {
    const gid = String(groupId || '');
    const uid = String(userId || '');
    if (!uid || uid === '0') return '';

    const pick = entry => {
      if (!entry) return '';
      return preferCard ? entry.card || entry.nickname : entry.nickname || entry.card;
    };

    if (!fresh && gid) {
      const cached = pick(memberDirectory.get(`${gid}:${uid}`));
      if (cached) return cached;
    }

    if (gid) {
      const m = await callApi('get_group_member_info', {
        group_id: Number(gid) || gid,
        user_id: Number(uid) || uid,
        no_cache: fresh,
      });
      if (m.ok && (m.data?.card || m.data?.nickname)) {
        rememberMember(gid, uid, { nickname: m.data.nickname, card: m.data.card });
        const picked = pick(memberDirectory.get(`${gid}:${uid}`));
        if (picked) return picked;
      }
    }

    if (gid) {
      const cached = pick(memberDirectory.get(`${gid}:${uid}`));
      if (cached) return cached;
    }

    const s = await callApi('get_stranger_info', { user_id: Number(uid) || uid });
    if (s.ok && s.data?.nickname) {
      if (gid) rememberMember(gid, uid, { nickname: s.data.nickname });
      return String(s.data.nickname).trim();
    }
    return uid;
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
      // 连接成功后预热群成员列表，确保退群/被踢成员即使未发过言也能解析出 QQ 号与昵称
      setTimeout(() => { warmAllGroupMembers().catch(() => {}); }, 800);
      if (warmTimer) clearInterval(warmTimer);
      warmTimer = setInterval(() => { warmAllGroupMembers().catch(() => {}); }, 30 * 60 * 1000);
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
        handler(payload);
        return;
      }

      // 群成员变动通知（入群欢迎 / 退群丢人 / 踢人信息）
      if (
        payload?.post_type === 'notice' &&
        (payload.notice_type === 'group_increase' || payload.notice_type === 'group_decrease') &&
        typeof assistant.handleGroupNotice === 'function'
      ) {
        const groupId = String(payload.group_id ?? '');
        if (!groupId || (allowedGroups.size > 0 && !allowedGroups.has(groupId))) return;
        const userId = String(payload.user_id ?? '');
        if (!userId || userId === '0') return;
        if (payload.self_id && userId === String(payload.self_id)) return;
        if (payload.sub_type === 'kick_me') return;

        const isIncrease = payload.notice_type === 'group_increase';
        const hintUserName = String(payload.user_name || payload.nickname || '').trim();
        if (hintUserName) {
          rememberMember(groupId, userId, { nickname: hintUserName });
        }
        const userName = await resolveUserName(groupId, userId, {
          preferCard: false,
          fresh: isIncrease && !hintUserName,
        });
        if (!isIncrease) {
          memberDirectory.delete(`${groupId}:${userId}`);
        }

        const operatorId = payload.operator_id ? String(payload.operator_id) : '';
        const isRealKick =
          !isIncrease &&
          payload.sub_type === 'kick' &&
          Boolean(operatorId) &&
          operatorId !== '0' &&
          operatorId !== userId;
        const hintOperatorName = String(payload.operator_name || '').trim();
        if (isRealKick && hintOperatorName) {
          rememberMember(groupId, operatorId, { nickname: hintOperatorName });
        }
        const operatorName = isRealKick
          ? await resolveUserName(groupId, operatorId, { preferCard: true })
          : '';

        const noticeReply = assistant.handleGroupNotice({
          noticeType: payload.notice_type,
          subType: isRealKick ? 'kick' : isIncrease ? String(payload.sub_type || 'approve') : 'leave',
          groupId,
          userId,
          userName,
          operatorId: isRealKick ? operatorId : '',
          operatorName,
        });
        const msg = buildOneBotReplySegments(noticeReply);
        if (msg) sendGroupMessage(payload.group_id, msg);
        return;
      }

      if (payload?.post_type !== 'message') return;
      const isGroup = payload.message_type === 'group';
      const isPrivate = payload.message_type === 'private';
      if (!isGroup && !isPrivate) return;

      const groupId = isGroup ? String(payload.group_id ?? '') : '';
      const userId = String(payload.user_id ?? '');
      const selfId = String(payload.self_id ?? '');
      if (selfId && userId === selfId) return;

      if (isGroup && allowedGroups.size > 0 && !allowedGroups.has(groupId)) {
        return;
      }

      if (isGroup && payload.sender) {
        rememberMember(groupId, userId, {
          nickname: payload.sender.nickname,
          card: payload.sender.card,
        });
      }

      const extracted = extractOneBotMessage(payload);
      const { text, mentioned, atAll, replyMessageId, atUsers, senderName } = extracted;
      let { images, senderRole } = extracted;
      if (!text && !mentioned && atUsers.length === 0 && !atAll) return;

      if (isGroup && isAdminCandidateText(text) && senderRole !== 'owner' && senderRole !== 'admin') {
        const memberRes = await callApi('get_group_member_info', {
          group_id: payload.group_id,
          user_id: payload.user_id,
        });
        if (memberRes.ok && memberRes.data?.role) {
          senderRole = String(memberRes.data.role).toLowerCase();
        }
      }

      let groupMemberPool = [];
      if (isGroup && atAll && /^[/#]?\s*roll\s+\d+/i.test(text)) {
        const listRes = await callApi('get_group_member_list', { group_id: payload.group_id });
        if (listRes.ok && Array.isArray(listRes.data)) {
          groupMemberPool = listRes.data;
        }
      }

      if (images.length === 0 && replyMessageId) {
        const cleanCmd = text.replace(/^[/#]/, '').trim();
        const parsedCmd = parseRuleCommand(cleanCmd);
        if (parsedCmd?.action === 'upsert' || isImageSearchTrigger(cleanCmd)) {
          const quotedRes = await callApi('get_msg', { message_id: replyMessageId });
          if (quotedRes.ok && quotedRes.data) {
            const quotedExtracted = extractOneBotMessage(quotedRes.data);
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
          selfId,
          groupId,
          senderRole,
          senderName,
          atUsers,
          atAll,
          groupMemberPool,
          images,
          adapter: 'onebot',
        });
      } catch (err) {
        console.error('[OneBot] 处理消息出错:', err.message);
        return;
      }

      // 执行附带的群管动作（如 set_group_ban 禁言）
      if (isGroup && Array.isArray(reply?.actions) && reply.actions.length > 0) {
        for (const act of reply.actions) {
          if (act.type === 'ban' && act.userId) {
            const banRes = await callApi('set_group_ban', {
              group_id: payload.group_id,
              user_id: Number(act.userId) || act.userId,
              duration: Number(act.duration) || 0,
            });
            if (!banRes.ok) {
              reply = {
                text: '禁言执行失败，请确认机器人已被设为群管理员（且目标非群主/管理员）。',
                images: [],
              };
            }
          }
        }
      }

      const message = buildOneBotReplySegments(reply);
      if (!message) return;

      if (isGroup) {
        sendGroupMessage(payload.group_id, message);
        return;
      }

      try {
        ws.send(JSON.stringify({
          action: 'send_private_msg',
          params: { user_id: payload.user_id, message },
          echo: `bh2-${Date.now()}`,
        }));
      } catch (err) {
        console.error('[OneBot] 发送私聊消息失败:', err.message);
      }
    });

    ws.addEventListener('close', () => {
      if (warmTimer) {
        clearInterval(warmTimer);
        warmTimer = null;
      }
      for (const [, resolveFn] of pendingRpc) resolveFn({ status: 'failed' });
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
