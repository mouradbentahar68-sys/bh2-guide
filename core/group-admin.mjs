import fs from 'node:fs';
import path from 'node:path';

const DICE_COOLDOWN_MS = 60 * 1000;

/**
 * 将含有 $at / $name / $qq / $admin 的模板展开为纯文本 + OneBot segments（支持真实 @）
 */
export function expandNoticeTemplate(template, { targetQq = '', targetName = '', adminQq = '', adminName = '', atTarget = 'user' } = {}) {
  const raw = String(template || '');
  if (!raw) return null;

  const replacedVars = raw
    .replace(/\$name/g, String(targetName || targetQq || ''))
    .replace(/\$qq/g, String(targetQq || ''))
    .replace(/\$admin/g, String(adminName || adminQq || ''));

  const atQq = atTarget === 'admin' ? String(adminQq || '') : String(targetQq || '');
  const chunks = replacedVars.split('$at');
  if (chunks.length === 1 || !atQq) {
    const plain = replacedVars.replace(/\$at/g, atQq ? `@${atQq}` : '');
    return { text: plain, segments: [{ type: 'text', data: { text: plain } }] };
  }

  const segments = [];
  const textPreview = [];
  chunks.forEach((part, idx) => {
    if (part) {
      segments.push({ type: 'text', data: { text: part } });
      textPreview.push(part);
    }
    if (idx < chunks.length - 1) {
      segments.push({ type: 'at', data: { qq: atQq } });
      textPreview.push(`@${atQq}`);
    }
  });
  return { text: textPreview.join(''), segments };
}

export function createGroupAdminService({
  guildDataDir,
  now = () => Date.now(),
  random = Math.random,
} = {}) {
  const settingsFile = path.join(guildDataDir, 'group-settings.json');
  let cache = { mtimeMs: -1, groups: {} };
  const diceCooldowns = new Map();

  function loadAll() {
    if (!fs.existsSync(settingsFile)) {
      cache = { mtimeMs: -1, groups: {} };
      return cache.groups;
    }
    try {
      const stat = fs.statSync(settingsFile);
      if (cache.mtimeMs === stat.mtimeMs) return cache.groups;
      const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      const groups = parsed?.groups && typeof parsed.groups === 'object' ? parsed.groups : {};
      cache = { mtimeMs: stat.mtimeMs, groups };
      return groups;
    } catch {
      return cache.groups;
    }
  }

  function saveAll(groups) {
    fs.mkdirSync(guildDataDir, { recursive: true });
    const tmp = `${settingsFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, groups }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, settingsFile);
    const stat = fs.statSync(settingsFile);
    cache = { mtimeMs: stat.mtimeMs, groups };
  }

  function getGroupConfig(groupId) {
    const gid = String(groupId || 'default');
    const groups = loadAll();
    const cur = groups[gid] || {};
    return {
      welcomeTemplate: String(cur.welcomeTemplate || ''),
      leaveTemplate: String(cur.leaveTemplate || ''),
      kickTemplate: String(cur.kickTemplate || ''),
      muteEnabled: cur.muteEnabled !== false,
      rollEnabled: cur.rollEnabled !== false,
    };
  }

  function updateGroupConfig(groupId, patch) {
    const gid = String(groupId || 'default');
    const groups = structuredClone(loadAll());
    groups[gid] = {
      ...getGroupConfig(gid),
      ...patch,
    };
    saveAll(groups);
    return groups[gid];
  }

  function buildMemberIncreaseReply({ groupId, userId, userName }) {
    const cfg = getGroupConfig(groupId);
    if (!cfg.welcomeTemplate) return null;
    return expandNoticeTemplate(cfg.welcomeTemplate, {
      targetQq: userId,
      targetName: userName || userId,
      atTarget: 'user',
    });
  }

  function buildMemberDecreaseReply({ groupId, subType, userId, userName, operatorId = '', operatorName = '' }) {
    const cfg = getGroupConfig(groupId);
    if (subType === 'kick') {
      if (!cfg.kickTemplate) return null;
      return expandNoticeTemplate(cfg.kickTemplate, {
        targetQq: userId,
        targetName: userName || userId,
        adminQq: operatorId,
        adminName: operatorName || operatorId,
        atTarget: 'admin',
      });
    }
    if (subType === 'leave') {
      if (!cfg.leaveTemplate) return null;
      return expandNoticeTemplate(cfg.leaveTemplate, {
        targetQq: userId,
        targetName: userName || userId,
        atTarget: 'user',
      });
    }
    return null;
  }

  function handleRoll({ groupId, count, atUsers = [], atAll = false, groupMemberPool = [], isAdmin = false, selfId = '' }) {
    const cfg = getGroupConfig(groupId);
    if (!cfg.rollEnabled) return null;

    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 50) {
      return { text: '抽签人数需为 1 ~ 50 之间的整数，例如：roll 1 @群友A @群友B' };
    }

    let candidates = [];
    if (atAll) {
      if (!isAdmin) {
        return { text: '仅群主或管理员可使用 @全体成员 抽签。' };
      }
      candidates = groupMemberPool
        .map(m => String(typeof m === 'object' ? m.user_id || m.qq : m))
        .filter(qq => qq && qq !== String(selfId));
    } else {
      candidates = [...new Set(atUsers.map(String).filter(qq => qq && qq !== String(selfId)))];
    }

    if (candidates.length === 0) {
      return { text: '请在指令中 @ 要参与抽签的群员，例如：roll 1 @群友A @群友B' };
    }
    if (n > candidates.length) {
      return { text: `候选共 ${candidates.length} 人，不能抽取 ${n} 人。` };
    }

    // Fisher-Yates 洗牌取前 n 个
    const pool = [...candidates];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const winners = pool.slice(0, n);

    const segments = [{ type: 'text', data: { text: `抽签结果（${candidates.length} 选 ${n}）：` } }];
    winners.forEach((qq, idx) => {
      if (idx > 0) segments.push({ type: 'text', data: { text: ' ' } });
      segments.push({ type: 'at', data: { qq } });
    });

    return {
      text: `抽签结果（${candidates.length} 选 ${n}）：${winners.map(q => `@${q}`).join(' ')}`,
      segments,
    };
  }

  function handleDice({ groupId, userId, diceCount, faceCount }) {
    const cfg = getGroupConfig(groupId);
    if (!cfg.rollEnabled) return null;

    const key = `${groupId || 'dm'}:${userId || 'local'}`;
    const curNow = now();
    const lastAt = diceCooldowns.get(key) || 0;
    if (userId && curNow - lastAt < DICE_COOLDOWN_MS) {
      const left = Math.ceil((DICE_COOLDOWN_MS - (curNow - lastAt)) / 1000);
      return { text: `掷骰子冷却中，请 ${left} 秒后再试。` };
    }
    if (userId) diceCooldowns.set(key, curNow);

    const rolls = [];
    for (let i = 0; i < diceCount; i++) {
      rolls.push(Math.floor(random() * faceCount) + 1);
    }
    const sum = rolls.reduce((a, b) => a + b, 0);
    const detail = diceCount === 1 ? `${sum}` : `[${rolls.join(', ')}] = ${sum}`;
    return { text: `🎲 ${diceCount}d${faceCount} 投掷结果：${detail}` };
  }

  return {
    getGroupConfig,
    updateGroupConfig,
    buildMemberIncreaseReply,
    buildMemberDecreaseReply,
    handleRoll,
    handleDice,
  };
}
