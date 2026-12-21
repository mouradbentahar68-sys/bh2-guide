import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RECORD_BASE = 'https://api-takumi-record.mihoyo.com';
const RECORD_SALT = 'xV8v4Qu54lUKrEYFZkJhB8cuOh9Asafs';
const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 分钟缓存，避免群内连续查全团触发 1034 风控

export const BH2_SERVERS = [
  { code: 'gf01', label: '国服', aliases: ['国服', '官服', '国服01', 'gf', 'gf01'] },
  { code: 'hun01', label: '混服1', aliases: ['混服', '混服1', '混服s1', '混1', 'hun01', 'hun1'] },
  { code: 'hun02', label: '混服2', aliases: ['混服2', '混服s2', '混2', 'hun02', 'hun2'] },
  { code: 'bb01', label: 'B服1', aliases: ['b服', 'b服1', 'b服01', 'b1', 'bilibili', 'bb01'] },
  { code: 'bb02', label: 'B服2', aliases: ['b服2', 'b服02', 'b2', 'bb02'] },
  { code: 'uc01', label: 'UC服1', aliases: ['uc', 'uc服', 'uc1', 'uc01'] },
  { code: 'uc02', label: 'UC服2', aliases: ['uc2', 'uc服2', 'uc02'] },
];

const SERVER_LABEL_BY_CODE = Object.fromEntries(BH2_SERVERS.map(s => [s.code, s.label]));

// 团战进攻点位映射（参考社区公开地图关卡编号）
const BATTLE_POINT_MAP = {
  1401: 'A', 1402: 'B', 1403: 'C', 1404: 'D', 1405: 'E', 1406: 'F', 1407: 'G', 1408: 'H', 1409: 'I',
  1411: 'A', 1412: 'B', 1413: 'C', 1414: 'D', 1415: 'E', 1416: 'F', 1417: 'G', 1418: 'H', 1419: 'I', 1420: 'J', 1421: 'K',
  1422: 'A', 1423: 'B', 1424: 'C', 1425: 'D', 1426: 'E', 1427: 'F', 1428: 'G',
  1429: 'A', 1430: 'B', 1431: 'C', 1432: 'D', 1433: 'E', 1434: 'F', 1435: 'G', 1436: 'H',
  1437: 'A', 1438: 'B', 1439: 'C', 1440: 'D', 1441: 'E', 1442: 'F', 1443: 'G', 1444: 'H', 1445: 'I',
  1446: 'A', 1447: 'B', 1448: 'C', 1449: 'D', 1450: 'E', 1451: 'F', 1452: 'G', 1453: 'H', 1454: 'I', 1455: 'J',
};

export function parseServerAlias(raw) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return '';
  for (const srv of BH2_SERVERS) {
    if (srv.aliases.includes(key)) return srv.code;
  }
  return '';
}

export function serverLabelOf(code) {
  return SERVER_LABEL_BY_CODE[code] || code || '国服';
}

export function mapBattlePoint(levelId) {
  const n = Number(levelId);
  if (BATTLE_POINT_MAP[n]) return `${BATTLE_POINT_MAP[n]}点`;
  return n ? `#${n}` : '-';
}

export function mapStageNumber(levelId) {
  const n = Number(levelId);
  if (n >= 6000 && n < 7000) {
    const sub = n % 10;
    if (sub >= 1 && sub <= 9) return `第${sub}关`;
  }
  return n ? `#${n}` : '-';
}

export function formatOffsetClock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}分${String(rem).padStart(2, '0')}秒`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return `${h}时${String(rm).padStart(2, '0')}分${String(rem).padStart(2, '0')}秒`;
}

export function formatDateShort(unixSec) {
  if (!unixSec) return '';
  const d = new Date(Number(unixSec) * 1000);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildRecordDs(queryStr, bodyStr = '') {
  const t = Math.floor(Date.now() / 1000);
  const r = String(Math.floor(Math.random() * 900000 + 100000));
  const sign = crypto
    .createHash('md5')
    .update(`salt=${RECORD_SALT}&t=${t}&r=${r}&b=${bodyStr}&q=${queryStr}`)
    .digest('hex');
  return `${t},${r},${sign}`;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export function createSocietyService({
  guildDataDir,
  getCookie = () => '',
  fetchImpl = globalThis.fetch,
  cacheTtlMs = DEFAULT_TTL_MS,
} = {}) {
  const bindingsFile = path.join(guildDataDir, 'bindings.json');
  const apiCache = new Map();
  let storeCache = { mtimeMs: -1, doc: { version: 1, users: {}, groups: {} } };

  function loadBindings() {
    if (!fs.existsSync(bindingsFile)) {
      storeCache = { mtimeMs: -1, doc: { version: 1, users: {}, groups: {} } };
      return storeCache.doc;
    }
    try {
      const stat = fs.statSync(bindingsFile);
      if (storeCache.mtimeMs === stat.mtimeMs) return storeCache.doc;
      const parsed = JSON.parse(fs.readFileSync(bindingsFile, 'utf8'));
      const doc = {
        version: 1,
        users: parsed?.users && typeof parsed.users === 'object' ? parsed.users : {},
        groups: parsed?.groups && typeof parsed.groups === 'object' ? parsed.groups : {},
      };
      storeCache = { mtimeMs: stat.mtimeMs, doc };
      return doc;
    } catch {
      return storeCache.doc;
    }
  }

  function saveBindings(doc) {
    fs.mkdirSync(guildDataDir, { recursive: true });
    const tmp = `${bindingsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, bindingsFile);
    const stat = fs.statSync(bindingsFile);
    storeCache = { mtimeMs: stat.mtimeMs, doc };
  }

  function ensureCookie() {
    const ck = String(getCookie() || '').trim();
    if (!ck) {
      const err = new Error('未配置 MIYOUSHE_COOKIE，请在本地 .env 中填入米游社网页端 Cookie 后重试。');
      err.code = 'NO_COOKIE';
      throw err;
    }
    return ck;
  }

  async function requestRecordApi(urlPath, paramsObj, { force = false } = {}) {
    const ck = ensureCookie();
    const sortedKeys = Object.keys(paramsObj).sort();
    const queryStr = sortedKeys.map(k => `${k}=${encodeURIComponent(paramsObj[k])}`).join('&');
    const cacheKey = `${urlPath}?${queryStr}`;
    const now = Date.now();
    if (!force && cacheTtlMs > 0) {
      const hit = apiCache.get(cacheKey);
      if (hit && now - hit.at < cacheTtlMs) return hit.payload;
    }

    const res = await fetchImpl(`${RECORD_BASE}${urlPath}?${queryStr}`, {
      headers: {
        Cookie: ck,
        DS: buildRecordDs(queryStr),
        'x-rpc-app_version': '2.71.1',
        'x-rpc-client_type': '5',
        'X-Requested-With': 'com.mihoyo.hyperion',
        Referer: 'https://webstatic.mihoyo.com/',
        Origin: 'https://webstatic.mihoyo.com/',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) miHoYoBBS/2.71.1',
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(12000) : undefined,
    });
    const json = await res.json();
    if (json?.retcode === 0) {
      apiCache.set(cacheKey, { at: now, payload: json });
    }
    return json;
  }

  function translateApiError(retcode, message = '') {
    const code = Number(retcode);
    if (code === 10001 || code === -100) return '本地米游社 Cookie 已失效，请在 .env 中更新 MIYOUSHE_COOKIE。';
    if (code === 1034) return '触发米游社频控验证码，请稍后再试。';
    if (code === 10102 || /not public/i.test(message)) return '该玩家未在米游社公开崩坏学园2战绩。';
    if (code === 1008) return '未找到对应角色，请确认 UID 与区服是否正确（且已在米游社绑定角色）。';
    return message || `米游社接口异常 (${retcode})`;
  }

  /**
   * 给定输入 ID（游戏内 UID 或米游社通行证 ID）与可选 server，自动定位角色并拉取 index + society 数据。
   */
  async function fetchFullPlayerRecord(rawId, preferredServer = '', { force = false } = {}) {
    const id = String(rawId || '').trim();
    if (!/^\d{3,12}$/.test(id)) {
      throw new Error('请输入有效的数字 UID。');
    }

    const tryRole = async (roleId, srv) => {
      const [socRes, idxRes] = await Promise.all([
        requestRecordApi('/game_record/app/bh2/api/society/get_profile', { role_id: roleId, server: srv }, { force }),
        requestRecordApi('/game_record/app/bh2/api/index', { role_id: roleId, server: srv }, { force }),
      ]);
      return { roleId: String(roleId), server: srv, socRes, idxRes };
    };

    // 1. 若明确指定了区服，直接查该区服
    if (preferredServer) {
      const hit = await tryRole(id, preferredServer);
      if (hit.socRes?.retcode === 0 || hit.idxRes?.retcode === 0) {
        return normalizeCombinedRecord(hit);
      }
      throw new Error(translateApiError(hit.socRes?.retcode ?? hit.idxRes?.retcode, hit.socRes?.message || hit.idxRes?.message));
    }

    // 2. 未指定区服：先并发探测主流游戏区服 + 米游社通行证绑定角色卡
    const serverCodes = BH2_SERVERS.map(s => s.code);
    const [cardRes, ...srvProbes] = await Promise.all([
      requestRecordApi('/game_record/app/card/wapi/getGameRecordCard', { uid: id }, { force }).catch(() => null),
      ...serverCodes.map(srv => tryRole(id, srv)),
    ]);

    const directOk = srvProbes.find(p => p.socRes?.retcode === 0 || p.idxRes?.retcode === 0);
    if (directOk) {
      return normalizeCombinedRecord(directOk);
    }

    // 若直接当游戏 UID 没找到，检查是否是米游社通行证 ID
    const bh2Card = (cardRes?.data?.list || []).find(
      c => String(c.game_id) === '3' || String(c.game_biz || '').includes('bh2'),
    );
    if (bh2Card?.game_role_id && bh2Card?.region) {
      const resolved = await tryRole(bh2Card.game_role_id, bh2Card.region);
      if (resolved.socRes?.retcode === 0 || resolved.idxRes?.retcode === 0) {
        return normalizeCombinedRecord(resolved);
      }
      throw new Error(translateApiError(resolved.socRes?.retcode, resolved.socRes?.message));
    }

    // 检查是否有明确的非 1008 错误（如 Cookie 失效 10001、未公开 10102、风控 1034）
    const nonMismatch = srvProbes.find(p => p.socRes && p.socRes.retcode !== 1008);
    if (nonMismatch) {
      throw new Error(translateApiError(nonMismatch.socRes.retcode, nonMismatch.socRes.message));
    }
    throw new Error(`未查到 UID「${id}」的角色数据，请确认该账号已在米游社绑定《崩坏学园2》并开启战绩公开。`);
  }

  function normalizeCombinedRecord({ roleId, server, socRes, idxRes }) {
    const role = idxRes?.data?.role || {};
    const stats = idxRes?.data?.stats || {};
    const profile = socRes?.data?.profile || {};
    const levelInfo = profile.level_info || {};
    const battleInfo = profile.battle_info || {};
    const privacyBlocked = socRes?.retcode === 10102 || idxRes?.retcode === 10102;

    const playSeconds = Number(stats.play_time) || 0;
    const playHours = playSeconds > 0 ? Math.round((playSeconds / 3600) * 10) / 10 : 0;
    const postRateRaw = Number(stats.post_rate) || 0;
    const postRatePct = postRateRaw > 0 ? (postRateRaw / 100).toFixed(1) + '%' : '0%';

    const stageHits = (Array.isArray(levelInfo.history) ? levelInfo.history : []).map((h, i) => ({
      index: i + 1,
      enterSec: Number(h.enter_time) || 0,
      enterText: formatOffsetClock(h.enter_time),
      stageLabel: mapStageNumber(h.level_id),
      passSec: Number(h.pass_time) || 0,
      ratePct: ((Number(h.contribute_rate) || 0) / 10).toFixed(1),
    }));

    const clearSec =
      levelInfo.begin_time && levelInfo.end_time && levelInfo.end_time >= levelInfo.begin_time
        ? Number(levelInfo.end_time) - Number(levelInfo.begin_time)
        : 0;

    const stageSummary = {
      exists: Boolean(levelInfo.exists_data || stageHits.length > 0 || levelInfo.map_name),
      mapName: levelInfo.map_name || '暂无本期团本记录',
      rank: Number(levelInfo.rank) || 0,
      beginTimeText: formatDateShort(levelInfo.begin_time),
      clearDurationText: clearSec > 0 ? formatOffsetClock(clearSec) : '-',
      totalRatePct: ((Number(levelInfo.contribute) || 0) / 10).toFixed(1),
      totalRateNum: (Number(levelInfo.contribute) || 0) / 10,
      hits: stageHits,
    };

    const battleMatches = (Array.isArray(battleInfo.history) ? battleInfo.history : []).map(m => {
      const hits = (Array.isArray(m.history) ? m.history : []).map((h, i) => ({
        index: i + 1,
        enterSec: Number(h.enter_time) || 0,
        enterText: formatOffsetClock(h.enter_time),
        pointLabel: mapBattlePoint(h.level_id),
        passSec: Number(h.pass_time) || 0,
        ratePct: ((Number(h.contribute_rate) || 0) / 10).toFixed(1),
      }));
      const startUnix = m.endtime ? Number(m.endtime) - 2 * 3600 : 0;
      const guildId = Number(profile.id) || 0;
      let opponentName = m.name2 || '';
      if (guildId && Number(m.id2) === guildId) opponentName = m.name1 || '';
      return {
        name1: (m.name1 || '').trim(),
        name2: (m.name2 || '').trim(),
        id1: m.id1,
        id2: m.id2,
        opponentName: opponentName.trim(),
        mapName: m.map_name || '团战地图',
        startTimeText: formatDateShort(startUnix),
        status: Number(m.status) || 0,
        totalRatePct: ((Number(m.contribute) || 0) / 10).toFixed(1),
        totalRateNum: (Number(m.contribute) || 0) / 10,
        hits,
      };
    });

    return {
      uid: String(roleId),
      server,
      serverLabel: serverLabelOf(server),
      privacyBlocked,
      nickname: role.nickname || '',
      level: Number(role.level) || 0,
      vipLevel: Number(stats.vip_level) || 0,
      playHours,
      handbookCount: Number(stats.handbook_count) || 0,
      postRatePct,
      petCount: Number(stats.pet_count) || 0,
      emblemCount: Number(stats.emblem_count) || 0,
      achieveCount: Number(stats.achieve_count) || 0,
      guild: {
        id: Number(profile.id) || 0,
        name: (profile.name || '').trim(),
        seasonId: Number(battleInfo.season_id) || 0,
        battleRank: Number(battleInfo.rank) || 0,
        battlePoint: Number(battleInfo.point) || 0,
        winCount: Number(battleInfo.win_count) || 0,
        stageRank: stageSummary.rank,
      },
      stage: stageSummary,
      battles: battleMatches,
    };
  }

  function ensureGroupRosterEntry(doc, groupId, entry) {
    if (!groupId) return;
    const gid = String(groupId);
    if (!doc.groups[gid]) {
      doc.groups[gid] = { members: [] };
    }
    const list = doc.groups[gid].members;
    const idx = list.findIndex(
      m => (entry.qq && m.qq === entry.qq) || String(m.uid) === String(entry.uid),
    );
    const merged = {
      uid: String(entry.uid),
      server: entry.server,
      nickname: entry.nickname || (idx >= 0 ? list[idx].nickname : '') || '',
      qq: entry.qq || (idx >= 0 ? list[idx].qq : '') || '',
      qqName: entry.qqName || (idx >= 0 ? list[idx].qqName : '') || '',
    };
    if (idx >= 0) list[idx] = merged;
    else list.push(merged);
  }

  async function bindUser({ userId, qqName = '', groupId = '', rawId, serverHint = '' }) {
    const record = await fetchFullPlayerRecord(rawId, serverHint);
    const doc = structuredClone(loadBindings());
    const qq = String(userId || '');
    if (qq) {
      doc.users[qq] = {
        uid: record.uid,
        server: record.server,
        nickname: record.nickname,
        guildId: record.guild.id,
        guildName: record.guild.name,
        qqName: String(qqName || doc.users[qq]?.qqName || ''),
        updatedAt: Date.now(),
      };
    }
    ensureGroupRosterEntry(doc, groupId, {
      uid: record.uid,
      server: record.server,
      nickname: record.nickname,
      qq,
      qqName,
    });
    saveBindings(doc);
    return record;
  }

  function unbindUser({ userId, groupId = '' }) {
    const qq = String(userId || '');
    const doc = structuredClone(loadBindings());
    const existed = doc.users[qq];
    delete doc.users[qq];
    if (groupId && doc.groups[groupId]?.members) {
      doc.groups[groupId].members = doc.groups[groupId].members.filter(m => m.qq !== qq);
    }
    saveBindings(doc);
    return existed || null;
  }

  async function addGroupMembers({ groupId, rawIds = [], serverHint = '' }) {
    const gid = String(groupId || 'default');
    const uniqueIds = [...new Set(rawIds.map(s => String(s).trim()).filter(s => /^\d{3,12}$/.test(s)))];
    if (uniqueIds.length === 0) {
      throw new Error('未识别到有效 UID，用法：添加团员 59367354 59956221');
    }
    const added = [];
    const failed = [];
    const doc = structuredClone(loadBindings());

    await mapLimit(uniqueIds, 4, async rawId => {
      try {
        const rec = await fetchFullPlayerRecord(rawId, serverHint);
        ensureGroupRosterEntry(doc, gid, {
          uid: rec.uid,
          server: rec.server,
          nickname: rec.nickname,
        });
        added.push(rec);
      } catch (err) {
        failed.push({ id: rawId, reason: err.message });
      }
    });

    if (added.length > 0) saveBindings(doc);
    return { added, failed };
  }

  function removeGroupMember({ groupId, targetUidOrQq }) {
    const gid = String(groupId || 'default');
    const key = String(targetUidOrQq || '').trim();
    const doc = structuredClone(loadBindings());
    const list = doc.groups[gid]?.members || [];
    const idx = list.findIndex(m => m.uid === key || m.qq === key || m.nickname === key);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    saveBindings(doc);
    return removed;
  }

  function resolveBoundTarget({ userId = '', atUsers = [], argText = '', groupId = '' }) {
    const doc = loadBindings();
    const cleanArg = String(argText || '').trim();
    const gid = String(groupId || 'default');
    const groupMembers = doc.groups[gid]?.members || [];

    // 1. 显式传入 @某人
    if (atUsers.length > 0) {
      const targetQq = String(atUsers[0]);
      const bound = doc.users[targetQq] || groupMembers.find(m => m.qq === targetQq);
      if (!bound) {
        return { error: `该群友尚未绑定账号（可让其发送「绑定 <UID>」或管理员发送「代绑 @他 <UID>」）。` };
      }
      return { uid: bound.uid, server: bound.server, qqName: bound.qqName || '' };
    }

    // 2. 显式传入数字 UID 或 区服+UID
    if (cleanArg) {
      const srvUidMatch = cleanArg.match(/^([A-Za-z\u4e00-\u9fa5]+\d?)?\s*(?:玩家)?\s*(\d{3,12})$/);
      if (srvUidMatch) {
        const srv = parseServerAlias(srvUidMatch[1] || '');
        if (!srvUidMatch[1] || srv) {
          return { uid: srvUidMatch[2], server: srv, qqName: '' };
        }
      }
      // 按本群已登记的游戏昵称或群昵称模糊查找
      const lower = cleanArg.toLowerCase();
      const byName = groupMembers.find(
        m =>
          (m.nickname && m.nickname.toLowerCase().includes(lower)) ||
          (m.qqName && m.qqName.toLowerCase().includes(lower)),
      );
      if (byName) {
        return { uid: byName.uid, server: byName.server, qqName: byName.qqName || '' };
      }
      return { error: `未在本群绑定名单中找到「${cleanArg}」，可直接输入数字 UID 查询。` };
    }

    // 3. 默认查发送者自己
    const selfBound = doc.users[String(userId)] || groupMembers.find(m => m.qq === String(userId));
    if (!selfBound) {
      return { error: '你还未绑定游戏账号，请先发送：绑定 <游戏UID或米游社ID>' };
    }
    return { uid: selfBound.uid, server: selfBound.server, qqName: selfBound.qqName || '' };
  }

  /**
   * 批量拉取本群登记的所有团员参团数据，生成社团统计汇总。
   */
  async function queryGroupSocietyReport({ groupId, sortBy = 'stage', force = false } = {}) {
    ensureCookie();
    const gid = String(groupId || 'default');
    const doc = loadBindings();
    let roster = [...(doc.groups[gid]?.members || [])];

    if (roster.length === 0) {
      return { empty: true };
    }

    const rows = await mapLimit(roster, 5, async member => {
      try {
        const rec = await fetchFullPlayerRecord(member.uid, member.server, { force });
        return {
          ok: true,
          uid: rec.uid,
          qqName: member.qqName || '',
          nickname: rec.nickname || member.nickname || rec.uid,
          guildId: rec.guild.id,
          guildName: rec.guild.name,
          guildMeta: rec.guild,
          stageMap: rec.stage.mapName,
          stageClearText: rec.stage.clearDurationText,
          stagePct: rec.stage.totalRateNum,
          stagePctText: `${rec.stage.totalRatePct}%`,
          stageHits: rec.stage.hits.length,
          battleOpponent: rec.battles[0]?.opponentName || '',
          battleMap: rec.battles[0]?.mapName || '',
          battleTime: rec.battles[0]?.startTimeText || '',
          battlePct: rec.battles[0]?.totalRateNum ?? 0,
          battlePctText: rec.battles[0] ? `${rec.battles[0].totalRatePct}%` : '0.0%',
          battleHits: rec.battles[0]?.hits.length ?? 0,
        };
      } catch (err) {
        return {
          ok: false,
          uid: member.uid,
          qqName: member.qqName || '',
          nickname: member.nickname || member.uid,
          errorShort: /未.*公开/.test(err.message) ? '未公开战绩' : '查询失败',
          stagePct: -1,
          battlePct: -1,
        };
      }
    });

    // 找出本群出现次数最多的主社团作为卡片抬头（并标注非本团成员，防止串团）
    const guildFreq = new Map();
    for (const r of rows) {
      if (r.ok && r.guildName) {
        const k = `${r.guildId}|${r.guildName}`;
        const prev = guildFreq.get(k) || { count: 0, sample: r };
        prev.count += 1;
        guildFreq.set(k, prev);
      }
    }
    let primaryGuild = null;
    for (const entry of guildFreq.values()) {
      if (!primaryGuild || entry.count > primaryGuild.count) primaryGuild = entry;
    }

    rows.sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      if (sortBy === 'battle') {
        if (b.battlePct !== a.battlePct) return b.battlePct - a.battlePct;
        return b.stagePct - a.stagePct;
      }
      if (b.stagePct !== a.stagePct) return b.stagePct - a.stagePct;
      return b.battlePct - a.battlePct;
    });

    const sample = primaryGuild?.sample;
    return {
      empty: false,
      sortBy,
      guildName: sample?.guildName || '本群绑定成员汇总',
      guildId: sample?.guildId || 0,
      stageRank: sample?.guildMeta?.stageRank || 0,
      battleRank: sample?.guildMeta?.battleRank || 0,
      battlePoint: sample?.guildMeta?.battlePoint || 0,
      seasonId: sample?.guildMeta?.seasonId || 0,
      stageMap: sample?.stageMap || '',
      stageClearText: sample?.stageClearText || '',
      battleOpponent: sample?.battleOpponent || '',
      battleMap: sample?.battleMap || '',
      battleTime: sample?.battleTime || '',
      rows,
    };
  }

  return {
    fetchFullPlayerRecord,
    bindUser,
    unbindUser,
    addGroupMembers,
    removeGroupMember,
    resolveBoundTarget,
    queryGroupSocietyReport,
  };
}
