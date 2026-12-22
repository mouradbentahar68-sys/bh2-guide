import fs from 'node:fs';
import path from 'node:path';

const DICE_COOLDOWN_MS = 60 * 1000;

export const DEFAULT_LEAVE_TEMPLATE = '$name($qq)退群了，真的太逊了！';
export const DEFAULT_KICK_TEMPLATE = '$name($qq)被$at移出群聊';

/**
 * 将含有 $at / $name / $qq / $admin 的模板展开为纯文本 + OneBot segments（支持真实 @ 并附带显示名）
 */
export function expandNoticeTemplate(
  template,
  { targetQq = '', targetName = '', adminQq = '', adminName = '', atTarget = 'user' } = {},
) {
  const raw = String(template || '');
  if (!raw) return null;

  const resolvedTargetName = String(targetName || targetQq || '');
  const resolvedAdminName = String(adminName || adminQq || '');

  const replacedVars = raw
    .replace(/\$name/g, resolvedTargetName)
    .replace(/\$qq/g, String(targetQq || ''))
    .replace(/\$admin/g, resolvedAdminName);

  const isAtAdmin = atTarget === 'admin';
  const atQq = isAtAdmin ? String(adminQq || '') : String(targetQq || '');
  const atDisplayName = isAtAdmin ? resolvedAdminName : resolvedTargetName;

  const chunks = replacedVars.split('$at');
  if (chunks.length === 1 || !atQq) {
    const plain = replacedVars.replace(/\$at/g, atDisplayName ? `@${atDisplayName}` : '');
    return { text: plain, segments: [{ type: 'text', data: { text: plain } }] };
  }

  const segments = [];
  const textPreview = [];
  const atData = atDisplayName && atDisplayName !== atQq ? { qq: atQq, name: atDisplayName } : { qq: atQq };

  chunks.forEach((part, idx) => {
    if (part) {
      segments.push({ type: 'text', data: { text: part } });
      textPreview.push(part);
    }
    if (idx < chunks.length - 1) {
      segments.push({ type: 'at', data: atData });
      textPreview.push(`@${atDisplayName || atQq}`);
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

    const welcomeTemplate = String(cur.welcomeTemplate || '');
    const welcomeEnabled = cur.welcomeEnabled !== undefined ? Boolean(cur.welcomeEnabled) : Boolean(welcomeTemplate);

    // 退群与踢人默认开启，使用内置模板；管理员可自由改文案，也可显式关闭
    const leaveEnabled = cur.leaveEnabled !== undefined ? Boolean(cur.leaveEnabled) : true;
    const leaveTemplate =
      cur.leaveTemplate !== undefined && String(cur.leaveTemplate) !== ''
        ? String(cur.leaveTemplate)
        : DEFAULT_LEAVE_TEMPLATE;

    const kickEnabled = cur.kickEnabled !== undefined ? Boolean(cur.kickEnabled) : true;
    const kickTemplate =
      cur.kickTemplate !== undefined && String(cur.kickTemplate) !== ''
        ? String(cur.kickTemplate)
        : DEFAULT_KICK_TEMPLATE;

    return {
      welcomeEnabled,
      welcomeTemplate,
      leaveEnabled,
      leaveTemplate,
      kickEnabled,
      kickTemplate,
      muteEnabled: cur.muteEnabled !== false,
      rollEnabled: cur.rollEnabled !== false,
      roastEnabled: cur.roastEnabled === true,
      flatterEnabled: cur.flatterEnabled !== false,
    };
  }

  function updateGroupConfig(groupId, patch) {
    const gid = String(groupId || 'default');
    const groups = structuredClone(loadAll());
    const prevRaw = groups[gid] || {};
    groups[gid] = {
      ...prevRaw,
      ...patch,
    };
    saveAll(groups);
    return getGroupConfig(gid);
  }

  function formatNoticeSettingsSummary(groupId) {
    const cfg = getGroupConfig(groupId);
    return [
      '【本群入群与退群提醒配置】',
      `· 入群欢迎：${cfg.welcomeEnabled && cfg.welcomeTemplate ? cfg.welcomeTemplate : '未开启（发「设置入群欢迎 内容」开启）'}`,
      `· 自己退群：${cfg.leaveEnabled ? cfg.leaveTemplate : '已关闭'}`,
      `· 管理踢人：${cfg.kickEnabled ? cfg.kickTemplate : '已关闭'}`,
      '可用变量：$at（艾特新成员/踢人管理）、$name（成员昵称）、$qq（成员QQ号）、$admin（踢人管理昵称）',
    ].join('\n');
  }

  function buildMemberIncreaseReply({ groupId, userId, userName }) {
    const cfg = getGroupConfig(groupId);
    if (!cfg.welcomeEnabled || !cfg.welcomeTemplate) return null;
    return expandNoticeTemplate(cfg.welcomeTemplate, {
      targetQq: userId,
      targetName: userName || userId,
      atTarget: 'user',
    });
  }

  function buildMemberDecreaseReply({
    groupId,
    subType,
    userId,
    userName,
    operatorId = '',
    operatorName = '',
  }) {
    const cfg = getGroupConfig(groupId);
    const opStr = String(operatorId || '').trim();
    const uidStr = String(userId || '').trim();
    // 兼容部分协议端（如 waylay）将主动退群也标记为 sub_type="kick" 但 operator_id=0 的情况
    const isRealKick = subType === 'kick' && Boolean(opStr) && opStr !== '0' && opStr !== uidStr;

    if (isRealKick) {
      if (!cfg.kickEnabled || !cfg.kickTemplate) return null;
      return expandNoticeTemplate(cfg.kickTemplate, {
        targetQq: uidStr,
        targetName: userName || uidStr,
        adminQq: opStr,
        adminName: operatorName || opStr,
        atTarget: 'admin',
      });
    }

    if (!cfg.leaveEnabled || !cfg.leaveTemplate) return null;
    return expandNoticeTemplate(cfg.leaveTemplate, {
      targetQq: uidStr,
      targetName: userName || uidStr,
      atTarget: 'user',
    });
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
    formatNoticeSettingsSummary,
    buildMemberIncreaseReply,
    buildMemberDecreaseReply,
    handleRoll,
    handleDice,
  };
}
