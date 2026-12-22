import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createUpService } from './up-service.mjs';
import { createGuideService } from './guide-service.mjs';
import { createKnowledgeService } from './knowledge-service.mjs';
import { createCustomRuleStore, downloadIncomingImageBuffer, parseRuleCommand } from './custom-rules.mjs';
import { createIconSearchService, isImageSearchTrigger } from './icon-search.mjs';
import { createGroupAdminService } from './group-admin.mjs';
import { createFunTalkService } from './fun-talk.mjs';
import { createMiyousheService, normalizeConstellation } from './miyoushe-service.mjs';
import { createSocietyService, parseServerAlias } from './society-service.mjs';
import {
  renderPlayerRecordCard,
  renderBattleDetailCard,
  renderLevelDetailCard,
  renderSocietyRosterCard,
} from './society-renderer.mjs';

const SELECTION_TTL_MS = 60 * 1000; // 装备编号选择 1 分钟内有效

// 避让群内其他机器人的娱乐抽卡/第三方功能口令
const EXTERNAL_BOT_RE = /^(?:(?:公主|魔女|魔法少女|梦想)(?:十连|百连)|manosaba\b)/i;

export function normalizeReply(reply) {
  if (!reply) return null;
  if (typeof reply === 'string') {
    return { text: reply, images: [] };
  }
  const out = {
    text: String(reply.text || ''),
    images: Array.isArray(reply.images) ? reply.images : [],
  };
  if (Array.isArray(reply.segments) && reply.segments.length > 0) {
    out.segments = reply.segments;
  }
  if (Array.isArray(reply.actions) && reply.actions.length > 0) {
    out.actions = reply.actions;
  }
  return out;
}

function pngOrFallbackText(pngBuf, fallbackText) {
  if (pngBuf) {
    return {
      text: '',
      images: [{ mime: 'image/png', base64: pngBuf.toString('base64') }],
    };
  }
  return { text: fallbackText, images: [] };
}

export function createAssistant(options = {}) {
  const cfg = getConfig();
  const root = options.root || cfg.root;
  const guildDataDir = options.guildDataDir || cfg.guildDataDir;
  const nowFn = options.now || (() => Date.now());

  const store = options.store || createKnowledgeStore({
    root,
    guildDataDir,
  });
  const customRules = options.customRules || createCustomRuleStore({
    guildDataDir: store.guildDataDir,
    onebotWsUrl: options.onebotWsUrl ?? cfg.onebotWsUrl,
    imageFetcher: options.imageFetcher,
  });
  const groupAdmin = options.groupAdmin || createGroupAdminService({
    guildDataDir: store.guildDataDir,
    now: nowFn,
    random: options.random,
  });
  const funTalk = options.funTalk || createFunTalkService({
    guildDataDir: store.guildDataDir,
    now: nowFn,
    random: options.random,
    userCooldownMs: options.funTalkCooldownMs,
  });
  const miyousheService = options.miyousheService ?? createMiyousheService({
    root,
    cacheDir: options.miyousheCacheDir,
  });
  const societyService = options.societyService || createSocietyService({
    guildDataDir: store.guildDataDir,
    getCookie: options.getMiyousheCookie || (() => options.miyousheCookie ?? getConfig().miyousheCookie),
    fetchImpl: options.societyFetch,
  });
  const equipService = createEquipService({ store });
  const iconSearchService = createIconSearchService({ root, equipService });
  const upService = options.upService || createUpService({
    root,
    equipService,
    cacheFile: options.upCacheFile,
    fetchImpl: options.upFetch,
  });
  const guideService = createGuideService({ store, miyousheService });
  const knowledgeService = options.knowledgeService || createKnowledgeService({
    root,
    docsDir: options.knowledgeDocsDir,
    guildDataDir: store.guildDataDir,
  });
  const prefix = options.prefix ?? cfg.botPrefix ?? '';
  const adminSet = new Set((options.adminUsers || cfg.botAdminUsers || []).map(String));

  const pendingSelections = new Map();

  function sessionKeyOf(context = {}) {
    return `${context.adapter || 'bot'}:${context.groupId || 'dm'}:${context.userId || 'local'}`;
  }

  function pruneExpiredSelections(now) {
    for (const [k, v] of pendingSelections.entries()) {
      if (v.expiresAt < now) pendingSelections.delete(k);
    }
  }

  function checkAdmin(context = {}) {
    if (context.adapter === 'cli') return true;
    const uid = String(context.userId || '');
    if (uid && adminSet.has(uid)) return true;
    const role = String(context.senderRole || '').toLowerCase();
    if (role === 'owner' || role === 'admin') return true;
    if (context.adapter !== 'onebot' && adminSet.size === 0 && !role) return true;
    return false;
  }

  function buildGroupHelpText(groupId = '') {
    const lines = [
      '【群指令一览】',
      '· 水瓶配装 / 处女配装 … —— 12 星灵配装图（发「配装表」看列表）',
      '· 节奏榜 / 使魔link / 割草搭配 / 祈愿解析 / 垃圾屋 / 最新测评',
      '· 攻略目录 / 查攻略 <词> / 黑话 <词> / 视频攻略 [词] —— 查开源攻略知识库（含萌新/回坑/机制/B站视频）',
      '· 查询13.5 / 先遣服     —— 按版本号查测试服装备更新一图流',
      '· cg / 立绘更新 / 13.4立绘 —— 查最新登录CG与版本立绘更新',
      '· 识图（附图或引用图片）—— 截图以图搜装备并出图鉴卡',
      '· 装备卡 <全名>         —— 按全名直出装备图鉴卡（含觉醒立绘）',
      '· 查询装备 / 装备查询   —— 支持多词组合搜（如：查询装备 角色系 喷雾 希露）',
      '· 查询up <装备名>       —— 查神器与使魔历史祈愿 UP 时间',
      '· 绑定[区服]玩家<UID>   —— 绑定账号（也可直接发「绑定 <UID>」）',
      '· 查询自己 / 查询@群友 / 团战明细 / 团本明细 / 查询社团',
      '· roll 数量 @目标 / 3d6 / 禁言我 / 舔我 / 舔他@ / 骂我 / 骂他@（嘴臭默认关闭，群管可「开启嘴臭」）',
    ];
    const chatTriggers = customRules.listRules(groupId).map(r => r.trigger);
    const fileTriggers = store.get().guild.commands
      .filter(c => !c.hidden && c.triggers?.length)
      .map(c => c.triggers[0]);
    const mergedCustom = [...new Set([...chatTriggers, ...fileTriggers])];
    if (mergedCustom.length > 0) {
      lines.push(`· 本群自定义：${mergedCustom.join('、')}（发「自定义列表」看详情）`);
    }
    return lines.join('\n');
  }

  function buildCustomRuleListText(groupId = '') {
    const chatRules = customRules.listRules(groupId);
    const fileCmds = store.get().guild.commands.filter(c => !c.hidden && c.triggers?.length);
    if (chatRules.length === 0 && fileCmds.length === 0) {
      return '当前暂无自定义回复规则。\n管理员可发「有人发关键词xxx你回xxx」（可附图）或「有人发xxx你回xxx」添加。';
    }

    const lines = ['【当前自定义回复】'];
    const exactList = chatRules.filter(r => r.matchType === 'exact');
    const kwList = chatRules.filter(r => r.matchType === 'keyword');

    if (exactList.length > 0) {
      lines.push(
        `· 精确匹配：${exactList.map(r => `${r.trigger}${r.images?.length ? '[图]' : ''}`).join('、')}`,
      );
    }
    if (kwList.length > 0) {
      lines.push(
        `· 关键词匹配：${kwList.map(r => `${r.trigger}${r.images?.length ? '[图]' : ''}`).join('、')}`,
      );
    }
    if (fileCmds.length > 0) {
      lines.push(
        `· 本地配置：${fileCmds.map(c => `${c.triggers[0]}${c.imageFile ? '[图]' : ''}`).join('、')}`,
      );
    }
    return lines.join('\n');
  }

  function saveSelectionSession(candidates, context) {
    const now = nowFn();
    pruneExpiredSelections(now);
    pendingSelections.set(sessionKeyOf(context), {
      items: candidates,
      expiresAt: now + SELECTION_TTL_MS,
    });
  }

  async function handleEquipCardDirect(rawName, context) {
    const name = String(rawName || '').trim();
    if (!name) return normalizeReply('用法：装备卡 <装备全名>，例如：装备卡 莱茵的清算');
    const exact = equipService.findExactItem(name);
    if (exact) {
      return normalizeReply(await equipService.renderDetailReply(exact));
    }
    const cands = equipService.searchCandidates(name, { limit: 10 });
    if (cands.length === 1) {
      return normalizeReply(await equipService.renderDetailReply(cands[0]));
    }
    if (cands.length > 1) {
      saveSelectionSession(cands, context);
      return normalizeReply(
        equipService.renderCandidateListReply(cands, { headerTitle: `未找到全名「${name}」，相近结果` }),
      );
    }
    const fuzzy = equipService.suggestFuzzyCandidates(name, { limit: 8 });
    if (fuzzy.length > 0) {
      saveSelectionSession(fuzzy, context);
      return normalizeReply(
        equipService.renderCandidateListReply(fuzzy, { headerTitle: `未找到「${name}」，猜你想找` }),
      );
    }
    return normalizeReply(`未找到与「${name}」相关的装备。`);
  }

  async function handleEquipQuery(rawKeyword, context) {
    const keyword = String(rawKeyword || '').trim();
    if (!keyword) {
      return normalizeReply('用法：查询装备<关键词或多条件>，例如：查询装备莱茵 或 查询装备 角色系 喷雾 希露');
    }

    const candidates = equipService.searchCandidates(keyword, { limit: 30 });
    if (candidates.length === 1) {
      pendingSelections.delete(sessionKeyOf(context));
      return normalizeReply(await equipService.renderDetailReply(candidates[0]));
    }
    if (candidates.length > 1) {
      saveSelectionSession(candidates, context);
      return normalizeReply(equipService.renderCandidateListReply(candidates));
    }

    // 常规匹配为 0 时，启动错别字/同音字近似检索，返回提示列表并开启 1 分钟编号选卡
    const fuzzy = equipService.suggestFuzzyCandidates(keyword, { limit: 10 });
    if (fuzzy.length > 0) {
      saveSelectionSession(fuzzy, context);
      return normalizeReply(
        equipService.renderCandidateListReply(fuzzy, { headerTitle: `未找到「${keyword}」，猜你想找` }),
      );
    }

    return normalizeReply(`未找到与「${keyword}」匹配的装备。`);
  }

  async function handleImageSearch(context) {
    const incoming = Array.isArray(context.images) ? context.images : [];
    if (incoming.length === 0) {
      return normalizeReply('请附带装备图标截图发送「识图」，或引用回复群内图片发送「识图」（尽量单独截取单个装备图标）。');
    }
    let buf = null;
    try {
      buf = await downloadIncomingImageBuffer(incoming[0], {
        onebotWsUrl: options.onebotWsUrl ?? cfg.onebotWsUrl,
        imageFetcher: options.imageFetcher,
      });
    } catch (err) {
      return normalizeReply(`读取图片失败（${err.message || '网络异常'}），请重新发送截图再试。`);
    }
    if (!buf) {
      return normalizeReply('未能读取到图片内容，请直接附带装备图标截图发送「识图」。');
    }

    const res = iconSearchService.searchByImageBuffer(buf, { limit: 8 });
    if (!res.ok) {
      if (res.reason === 'no_index') {
        return normalizeReply('本地尚未准备装备图标索引，请先在服务端执行 npm run update 拉取图标数据。');
      }
      if (res.reason === 'too_wide') {
        return normalizeReply('截图长宽比过大，请尽量单独框选正方形装备图标后再试。');
      }
      return normalizeReply('未能识别出对应装备，请尽量单独截取清晰的装备图标后再试。');
    }

    if (res.confidentSingle) {
      pendingSelections.delete(sessionKeyOf(context));
      return normalizeReply(await equipService.renderDetailReply(res.matches[0].item));
    }

    const cands = res.matches.map(m => m.item);
    saveSelectionSession(cands, context);
    return normalizeReply(
      equipService.renderCandidateListReply(cands, { headerTitle: '以图搜装备 · 匹配候选' }),
    );
  }

  function handleGroupAdminAndTools(rawBody, t, context) {
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];

    // 1. 入群欢迎 / 退群信息 / 踢人信息 设置、关闭、查看与预览测试
    if (/^(?:群通知设置|查看迎新|查看入群欢迎|查看退群信息)$/.test(t)) {
      return normalizeReply(groupAdmin.formatNoticeSettingsSummary(context.groupId));
    }

    if (/^关闭(?:入群欢迎|入群提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改入群欢迎。');
      groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: false });
      return normalizeReply('已关闭本群入群欢迎。');
    }

    if (/^关闭(?:退群信息|退群提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改退群信息。');
      groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: false });
      return normalizeReply('已关闭本群退群提醒。');
    }

    if (/^关闭(?:踢人信息|踢人提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改踢人信息。');
      groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: false });
      return normalizeReply('已关闭本群踢人提醒。');
    }

    const welcomeMatch = rawBody.match(/^设置(?:入群欢迎|入群提醒|欢迎词)(?:\s+([\s\S]+))?$/);
    if (welcomeMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置入群欢迎。');
      const tpl = (welcomeMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: false });
        return normalizeReply('已关闭本群入群欢迎。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: true, welcomeTemplate: tpl });
      return normalizeReply(`已更新本群入群欢迎（可发「测试入群欢迎」预览效果）。`);
    }

    const leaveMatch = rawBody.match(/^设置(?:退群信息|退群提醒|退群词)(?:\s+([\s\S]+))?$/);
    if (leaveMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置退群信息。');
      const tpl = (leaveMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: false });
        return normalizeReply('已关闭本群退群提醒。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: true, leaveTemplate: tpl });
      return normalizeReply(`已更新本群退群提醒：${tpl}`);
    }

    const kickMatch = rawBody.match(/^设置(?:踢人信息|踢人提醒|踢人词)(?:\s+([\s\S]+))?$/);
    if (kickMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置踢人信息。');
      const tpl = (kickMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: false });
        return normalizeReply('已关闭本群踢人提醒。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: true, kickTemplate: tpl });
      return normalizeReply(`已更新本群踢人提醒：${tpl}`);
    }

    const testNoticeMatch = t.match(/^测试(入群欢迎|退群信息|踢人信息)$/);
    if (testNoticeMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可执行通知预览。');
      const kind = testNoticeMatch[1];
      const sampleQq = String(context.userId || '10001');
      const sampleName = String(context.senderName || '测试萌新');
      if (kind === '入群欢迎') {
        const rep = groupAdmin.buildMemberIncreaseReply({
          groupId: context.groupId,
          userId: sampleQq,
          userName: sampleName,
        });
        return normalizeReply(rep || '本群尚未开启入群欢迎，请先发送：设置入群欢迎 <欢迎文案>');
      }
      if (kind === '退群信息') {
        const rep = groupAdmin.buildMemberDecreaseReply({
          groupId: context.groupId,
          subType: 'leave',
          userId: sampleQq,
          userName: sampleName,
        });
        return normalizeReply(rep || '本群当前已关闭退群提醒。');
      }
      const rep = groupAdmin.buildMemberDecreaseReply({
        groupId: context.groupId,
        subType: 'kick',
        userId: '10002',
        userName: '测试成员',
        operatorId: sampleQq,
        operatorName: sampleName,
      });
      return normalizeReply(rep || '本群当前已关闭踢人提醒。');
    }

    // 2. 功能开关（启用/禁用禁言、抽签，以及开启/关闭嘴臭、舔人）
    const toggleMatch = t.match(/^(启用|禁用|开启|关闭|打开)(禁言|抽签|嘴臭|舔人)$/);
    if (toggleMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可切换群功能开关。');
      const verb = toggleMatch[1];
      const enabled = verb === '启用' || verb === '开启' || verb === '打开';
      const feat = toggleMatch[2];
      if (feat === '禁言') {
        groupAdmin.updateGroupConfig(context.groupId, { muteEnabled: enabled });
      } else if (feat === '抽签') {
        groupAdmin.updateGroupConfig(context.groupId, { rollEnabled: enabled });
      } else if (feat === '嘴臭') {
        groupAdmin.updateGroupConfig(context.groupId, { roastEnabled: enabled });
      } else {
        groupAdmin.updateGroupConfig(context.groupId, { flatterEnabled: enabled });
      }
      return normalizeReply(`已${enabled ? '开启' : '关闭'}本群「${feat}」功能。`);
    }

    // 2.5 群内互动：骂我 / 骂他@xxx（默认关闭，需管理员「开启嘴臭」）；舔我 / 舔他@xxx（彩虹屁情话）
    if (/^骂我$/.test(t) || (/^(?:骂他|骂她|骂它)$/.test(t)) || (/^骂$/.test(t) && (atUsers.length > 0 || context.mentioned || context.atAll))) {
      const cfg = groupAdmin.getGroupConfig(context.groupId);
      const res = funTalk.handleRoast({
        groupId: context.groupId,
        userId: context.userId,
        atUsers,
        atAll: Boolean(context.atAll),
        mentioned: Boolean(context.mentioned),
        selfTarget: /^骂我$/.test(t),
        enabled: cfg.roastEnabled,
      });
      return normalizeReply(res);
    }

    if (/^(?:舔我|夸我)$/.test(t) || (/^(?:舔他|舔她|舔它|夸他|夸她|夸它)$/.test(t)) || (/^(?:舔|夸)$/.test(t) && (atUsers.length > 0 || context.mentioned || context.atAll))) {
      const cfg = groupAdmin.getGroupConfig(context.groupId);
      const res = funTalk.handleFlatter({
        groupId: context.groupId,
        userId: context.userId,
        atUsers,
        atAll: Boolean(context.atAll),
        mentioned: Boolean(context.mentioned),
        selfTarget: /^(?:舔我|夸我)$/.test(t),
        enabled: cfg.flatterEnabled,
      });
      return normalizeReply(res);
    }

    // 3. 快捷禁言：禁言@目标（10分钟）、闭嘴@目标（10秒）、解禁@目标、禁言我（1分钟）
    if (/^禁言我$/.test(t)) {
      if (!groupAdmin.getGroupConfig(context.groupId).muteEnabled) return null;
      if (!context.userId) return normalizeReply('仅在群聊中支持自助禁言。');
      return normalizeReply({
        text: '满足你的要求，禁言 1 分钟。',
        actions: [{ type: 'ban', userId: String(context.userId), duration: 60 }],
      });
    }

    if (/^(?:禁言|闭嘴|解禁)$/.test(t) && atUsers.length > 0) {
      if (!groupAdmin.getGroupConfig(context.groupId).muteEnabled) return null;
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可使用禁言指令。');
      const duration = t === '禁言' ? 600 : t === '闭嘴' ? 10 : 0;
      const actions = atUsers.map(qq => ({ type: 'ban', userId: String(qq), duration }));
      const desc = duration === 0 ? '已解除禁言。' : `已执行禁言（${duration >= 60 ? `${duration / 60} 分钟` : `${duration} 秒`}）。`;
      return normalizeReply({ text: desc, actions });
    }

    // 4. 抽签：roll 数字 @目标（或管理员 @全体成员）
    const rollMatch = t.match(/^roll\s+(\d+)\s*$/i);
    if (rollMatch && (atUsers.length > 0 || context.atAll || /^roll\s+\d+$/i.test(t))) {
      const res = groupAdmin.handleRoll({
        groupId: context.groupId,
        count: Number(rollMatch[1]),
        atUsers,
        atAll: Boolean(context.atAll),
        groupMemberPool: context.groupMemberPool || [],
        isAdmin: checkAdmin(context),
        selfId: context.selfId || '',
      });
      return normalizeReply(res);
    }

    // 5. 掷骰子：数字1d数字2（最多 10 个，最大 9999 面，每人每分钟 1 次）
    const diceMatch = t.match(/^(\d{1,2})[dD](\d{1,4})$/);
    if (diceMatch) {
      const cnt = Number(diceMatch[1]);
      const faces = Number(diceMatch[2]);
      if (cnt >= 1 && cnt <= 10 && faces >= 2 && faces <= 9999) {
        return normalizeReply(
          groupAdmin.handleDice({
            groupId: context.groupId,
            userId: context.userId,
            diceCount: cnt,
            faceCount: faces,
          }),
        );
      }
    }

    return undefined;
  }

  async function handlePlayerAndSocietyCommands(t, context) {
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];

    const bindMatch =
      t.match(/^绑定([A-Za-z\u4e00-\u9fa5]{1,6}\d?)?玩家\s*(\d{3,12})$/i) ||
      t.match(/^绑定(?:账号)?\s*(?:([A-Za-z\u4e00-\u9fa5]{1,6}\d?)\s+)?(\d{3,12})$/i);
    if (bindMatch) {
      const srvRaw = (bindMatch[1] || '').trim();
      const srvCode = srvRaw ? parseServerAlias(srvRaw) : '';
      if (srvRaw && !srvCode) {
        return normalizeReply(`暂未识别区服「${srvRaw}」，支持：国服、混服1、混服2、B服1、B服2、UC服1、UC服2（也可直接发「绑定 ${bindMatch[2]}」自动识别）。`);
      }
      try {
        const rec = await societyService.bindUser({
          userId: context.userId,
          qqName: context.senderName || '',
          groupId: context.groupId,
          rawId: bindMatch[2],
          serverHint: srvCode,
        });
        const guildPart = rec.guild.name ? `｜社团：${rec.guild.name}` : '';
        return normalizeReply(`绑定成功：${rec.nickname || rec.uid}（${rec.serverLabel} UID ${rec.uid}${guildPart}）`);
      } catch (err) {
        return normalizeReply(`绑定失败：${err.message}`);
      }
    }

    if (/^(?:解绑|解绑账号)$/.test(t)) {
      const removed = societyService.unbindUser({ userId: context.userId, groupId: context.groupId });
      return normalizeReply(removed ? `已解绑账号：${removed.nickname || removed.uid}` : '你当前未绑定游戏账号。');
    }

    const proxyBindMatch = t.match(/^代绑\s*(?:([A-Za-z\u4e00-\u9fa5]{1,6}\d?)\s+)?(\d{3,12})$/i);
    if (proxyBindMatch && atUsers.length > 0) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可代绑他人账号。');
      const srvCode = proxyBindMatch[1] ? parseServerAlias(proxyBindMatch[1]) : '';
      try {
        const rec = await societyService.bindUser({
          userId: atUsers[0],
          qqName: '',
          groupId: context.groupId,
          rawId: proxyBindMatch[2],
          serverHint: srvCode,
        });
        return normalizeReply(`已为群友绑定：${rec.nickname || rec.uid}（${rec.serverLabel} UID ${rec.uid}）`);
      } catch (err) {
        return normalizeReply(`代绑失败：${err.message}`);
      }
    }

    const batchAddMatch = t.match(/^(?:添加团员|导入团员)\s*([\s\S]+)$/);
    if (batchAddMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可批量添加团员。');
      const rawTokens = batchAddMatch[1].split(/[\s,，;；、]+/).filter(Boolean);
      let srvHint = '';
      if (rawTokens.length > 1 && parseServerAlias(rawTokens[0])) {
        srvHint = parseServerAlias(rawTokens.shift());
      }
      try {
        const { added, failed } = await societyService.addGroupMembers({
          groupId: context.groupId,
          rawIds: rawTokens,
          serverHint: srvHint,
        });
        const parts = [`已成功录入 ${added.length} 名团员`];
        if (added.length > 0) {
          parts.push(`（${added.slice(0, 8).map(r => r.nickname || r.uid).join('、')}${added.length > 8 ? '…' : ''}）`);
        }
        if (failed.length > 0) {
          parts.push(`\n失败 ${failed.length} 条：${failed.slice(0, 3).map(f => `${f.id}(${f.reason})`).join('；')}`);
        }
        return normalizeReply(parts.join(''));
      } catch (err) {
        return normalizeReply(err.message);
      }
    }

    const removeMemberMatch = t.match(/^移除团员\s*(.*)$/);
    if (removeMemberMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可移除团员。');
      const targetKey = atUsers[0] || removeMemberMatch[1].trim();
      if (!targetKey) return normalizeReply('用法：移除团员 <UID或@群友>');
      const removed = societyService.removeGroupMember({
        groupId: context.groupId,
        targetUidOrQq: targetKey,
      });
      return normalizeReply(removed ? `已从本群社团名单移除：${removed.nickname || removed.uid}` : `未在本群名单中找到「${targetKey}」。`);
    }

    const battleDetailMatch = t.match(/^(?:团战明细|查询团战)(?:\s+([\s\S]*))?$/);
    if (battleDetailMatch) {
      let rest = String(battleDetailMatch[1] || '').trim();
      let matchIdx = 0;
      const idxTag = rest.match(/(?:^|\s)#?([1-4])$/);
      if (idxTag && (rest.startsWith('#') || rest.includes(' #'))) {
        matchIdx = Number(idxTag[1]) - 1;
        rest = rest.slice(0, idxTag.index).trim();
      }
      const target = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers,
        argText: rest,
        groupId: context.groupId,
      });
      if (target.error) return normalizeReply(target.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(target.uid, target.server);
        const png = renderBattleDetailCard(rec, matchIdx);
        const cur = rec.battles[matchIdx] || rec.battles[0];
        const fallback = cur
          ? `【${rec.nickname} 团战明细】对阵 ${cur.opponentName}（${cur.mapName}）贡献 ${cur.totalRatePct}%（${cur.hits.length}刀）\n` +
            cur.hits.map(h => `#${h.index} ${h.enterText} ${h.pointLabel} ${h.passSec}s ${h.ratePct}%`).join('\n')
          : `${rec.nickname} 暂无近期团战记录。`;
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询团战明细失败：${err.message}`);
      }
    }

    const stageDetailMatch = t.match(/^(?:团本明细|查询团本)(?:\s+([\s\S]*))?$/);
    if (stageDetailMatch) {
      const rest = String(stageDetailMatch[1] || '').trim();
      const target = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers,
        argText: rest,
        groupId: context.groupId,
      });
      if (target.error) return normalizeReply(target.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(target.uid, target.server);
        const png = renderLevelDetailCard(rec);
        const fallback =
          `【${rec.nickname} 团本明细】${rec.stage.mapName} 总贡献 ${rec.stage.totalRatePct}%（${rec.stage.hits.length}刀）\n` +
          rec.stage.hits.map(h => `#${h.index} ${h.enterText} ${h.stageLabel} ${h.ratePct}%`).join('\n');
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询团本明细失败：${err.message}`);
      }
    }

    const societyMatch =
      t.match(/^查询社团(?:\s*#\s*(团本|团战))?$/) ||
      t.match(/^(团本|团战)统计$/);
    if (societyMatch) {
      const modeWord = societyMatch[1] || '团本';
      const sortBy = modeWord === '团战' ? 'battle' : 'stage';
      try {
        const report = await societyService.queryGroupSocietyReport({
          groupId: context.groupId,
          sortBy,
        });
        if (report.empty) {
          return normalizeReply(
            '本群暂未登记任何团员账号。\n· 群友可发送「绑定 <游戏UID>」自助登记\n· 管理员可发送「添加团员 <UID1> <UID2> …」批量录入',
          );
        }
        const png = renderSocietyRosterCard(report);
        const fallback =
          `【${report.guildName}】团本排行:${report.stageRank || '-'} 团战排行:${report.battleRank || '-'}\n` +
          report.rows
            .map(r => (r.ok ? `${r.nickname}(${r.uid}) 团本:${r.stagePctText} 团战:${r.battlePctText}` : `${r.nickname}(${r.uid}) ${r.errorShort}`))
            .join('\n');
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询社团失败：${err.message}`);
      }
    }

    let playerTarget = null;
    if (/^查询自己$/.test(t) || (/^查询$/.test(t) && atUsers.length > 0)) {
      playerTarget = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers: /^查询自己$/.test(t) ? [] : atUsers,
        groupId: context.groupId,
      });
    } else {
      const pMatch = t.match(/^查询([A-Za-z\u4e00-\u9fa5]{1,6}\d?)?玩家\s*(\d{3,12})$/i);
      if (pMatch) {
        const srvRaw = (pMatch[1] || '').trim();
        const srvCode = srvRaw ? parseServerAlias(srvRaw) : '';
        if (srvRaw && !srvCode) {
          return normalizeReply(`暂未识别区服「${srvRaw}」，可直接发送「查询玩家${pMatch[2]}」自动识别。`);
        }
        playerTarget = { uid: pMatch[2], server: srvCode };
      }
    }

    if (playerTarget) {
      if (playerTarget.error) return normalizeReply(playerTarget.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(playerTarget.uid, playerTarget.server);
        const png = renderPlayerRecordCard(rec);
        const fallback = `${rec.nickname}（${rec.serverLabel} UID ${rec.uid}）LV.${rec.level}｜社团：${rec.guild.name || '-'}｜团本 ${rec.stage.totalRatePct}%｜最新团战 ${rec.battles[0]?.totalRatePct || '0.0'}%`;
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询失败：${err.message}`);
      }
    }

    return undefined;
  }

  function handleGroupNotice(event = {}) {
    if (event.noticeType === 'group_increase') {
      return normalizeReply(
        groupAdmin.buildMemberIncreaseReply({
          groupId: event.groupId,
          userId: event.userId,
          userName: event.userName,
        }),
      );
    }
    if (event.noticeType === 'group_decrease') {
      return normalizeReply(
        groupAdmin.buildMemberDecreaseReply({
          groupId: event.groupId,
          subType: event.subType,
          userId: event.userId,
          userName: event.userName,
          operatorId: event.operatorId,
          operatorName: event.operatorName,
        }),
      );
    }
    return null;
  }

  async function handleMessage(rawText, context = {}) {
    const trimmed = String(rawText || '').trim();
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];
    if (!trimmed && atUsers.length === 0 && !context.atAll) return null;

    let body = trimmed;
    let hasPrefix = false;
    if (prefix && body.startsWith(prefix)) {
      body = body.slice(prefix.length).trim();
      hasPrefix = true;
    } else if (body.startsWith('/') || body.startsWith('#')) {
      body = body.slice(1).trim();
      hasPrefix = true;
    }

    if (prefix && !hasPrefix && !context.mentioned) {
      return null;
    }

    const t = body.trim();
    if (!t) return null;

    // 0. 群聊自定义规则管理（有人发[关键词]A你回B / 不再回复[关键词]A / 自定义列表）
    const ruleCmd = parseRuleCommand(t);
    if (ruleCmd) {
      if (ruleCmd.action === 'list') {
        return normalizeReply(buildCustomRuleListText(context.groupId));
      }
      if (ruleCmd.action === 'upsert') {
        if (!checkAdmin(context)) {
          return normalizeReply('仅群主或管理员可设置自定义回复。');
        }
        const res = await customRules.upsertRule({
          groupId: context.groupId,
          matchType: ruleCmd.matchType,
          trigger: ruleCmd.trigger,
          replyText: ruleCmd.replyText,
          incomingImages: context.images || [],
          userId: context.userId,
        });
        return normalizeReply(res.message);
      }
      if (ruleCmd.action === 'delete') {
        if (!checkAdmin(context)) {
          if (customRules.hasMatchingRule({
            groupId: context.groupId,
            matchType: ruleCmd.matchType,
            trigger: ruleCmd.trigger,
            fallbackKeyword: ruleCmd.fallbackKeyword,
          })) {
            return normalizeReply('仅群主或管理员可删除自定义回复。');
          }
          return null;
        }
        const res = customRules.deleteRule({
          groupId: context.groupId,
          matchType: ruleCmd.matchType,
          trigger: ruleCmd.trigger,
          fallbackKeyword: ruleCmd.fallbackKeyword,
        });
        return normalizeReply(res.message);
      }
    }

    // 1. 装备查询 1 分钟内的编号选择
    if (!hasPrefix && /^\d{1,2}$/.test(t)) {
      const now = nowFn();
      const sKey = sessionKeyOf(context);
      const pending = pendingSelections.get(sKey);
      if (!pending || pending.expiresAt < now) {
        if (pending) pendingSelections.delete(sKey);
        return null;
      }
      const idx = Number(t);
      if (idx >= 1 && idx <= pending.items.length) {
        return normalizeReply(await equipService.renderDetailReply(pending.items[idx - 1]));
      }
      return null;
    }

    if (!hasPrefix && !context.mentioned && EXTERNAL_BOT_RE.test(t)) {
      return null;
    }

    // 2. 公开菜单「群指令」与隐藏管理员指令「刷新攻略」
    if (/^群指令$/i.test(t) || ((hasPrefix || context.mentioned) && /^(?:群指令|help|帮助|指令)$/i.test(t))) {
      return normalizeReply(buildGroupHelpText(context.groupId));
    }

    if (/^(?:刷新攻略|重载攻略)$/i.test(t)) {
      if (!checkAdmin(context)) {
        return null;
      }
      const snap = store.reload();
      const chatList = customRules.reload();
      const kbState = knowledgeService.reload();
      let remoteNote = '';
      if (miyousheService) {
        try {
          await miyousheService.getTopicPost('tier', { force: true, maxImages: 0 });
          remoteNote = '，已同步米游社最新攻略列表';
        } catch {
          remoteNote = '（米游社远端刷新失败，保留本地缓存）';
        }
      }
      return normalizeReply(
        `已刷新配置（群聊规则 ${chatList.length} 条，本地配置 ${snap.guild.commands.length} 条，知识库 ${kbState.docs.length} 篇/${kbState.sections.length} 节）${remoteNote}。`,
      );
    }

    // 3. 群管理设置、禁言与抽签骰子
    const adminToolReply = handleGroupAdminAndTools(body, t, context);
    if (adminToolReply !== undefined) {
      return adminToolReply;
    }

    // 4. 精确自定义指令（群内「有人发A你回B」优先，其次本地 guild-data/）
    const exactChatHit = customRules.matchExact(context.groupId, t);
    if (exactChatHit) {
      return normalizeReply(exactChatHit);
    }
    const customFileHit = guideService.matchCustomCommand(t);
    if (customFileHit) {
      return normalizeReply(customFileHit);
    }

    // 5. 账号绑定、玩家战绩卡、团战/团本逐刀明细与全团统计长图
    const societyReply = await handlePlayerAndSocietyCommands(t, context);
    if (societyReply !== undefined) {
      return societyReply;
    }

    // 6. 图鉴系列指令：装备卡 <全名> / 查询装备|装备查询 <关键词或多条件> / 查询up|up查询 <装备名>
    const cardMatch = t.match(/^装备卡\s*(.+)$/);
    if (cardMatch) {
      return handleEquipCardDirect(cardMatch[1], context);
    }

    const equipMatch = t.match(/^(?:查询装备|装备查询)(?:\s*(.*))$/);
    if (equipMatch) {
      return handleEquipQuery(equipMatch[1], context);
    }

    const upMatch = t.match(/^(?:查询\s*up|up\s*查询)\s*(.+)$/i);
    if (upMatch) {
      return normalizeReply(await upService.queryUpHistory(upMatch[1]));
    }

    if (isImageSearchTrigger(t)) {
      return handleImageSearch(context);
    }

    // 7. 关键词包含匹配规则
    const keywordChatHit = customRules.matchKeyword(context.groupId, t);
    if (keywordChatHit) {
      return normalizeReply(keywordChatHit);
    }

    // 8. 社区公开攻略
    if (/^(?:垃圾屋|共鸣屋)(?:推荐|推荐表|兑换表)?$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('trash'));
    }
    if (/^(?:星灵)?节奏榜$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('tier'));
    }
    if (/^(?:使魔\s*link(?:\s*搭配)?|link\s*搭配|link\s*表)$/i.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('link'));
    }
    if (/^(?:割草搭配|割草配装|割草攻略|割草一图流)$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('mow'));
    }
    if (/^(?:祈愿解析|当期祈愿)$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('wish'));
    }
    const reviewMatch = t.match(/^(?:最新测评|装备测评)(?:\s+(.+))?$/) || t.match(/^测评\s+(.+)$/);
    if (reviewMatch) {
      return normalizeReply(await guideService.formatReviewReply((reviewMatch[1] || '').trim()));
    }
    const betaMatch =
      t.match(/^查询\s*(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)(?:\s*(?:测试服|先遣服|版本|速览|一图流))?$/i) ||
      t.match(/^(?:查询)?\s*(?:测试服|先遣服)\s*(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)?(?:\s*(?:速览|一图流))?$/i) ||
      t.match(/^(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)\s*(?:测试服|先遣服)(?:\s*(?:速览|一图流))?$/i);
    if (betaMatch) {
      return normalizeReply(await guideService.formatBetaReply((betaMatch[1] || '').trim()));
    }
    if (/^(?:cg|登录\s*cg|最新\s*cg|最新登录\s*cg)$/i.test(t)) {
      return normalizeReply(await guideService.formatArtworkReply('cg', '', { loginOnly: true }));
    }
    const cgVerMatch =
      t.match(/^(?:查询\s*cg|剧情\s*cg|cg\s*更新)(?:\s*(\d{1,2}\.\d{1,2}))?$/i) ||
      t.match(/^(?:查询)?\s*(\d{1,2}\.\d{1,2})\s*(?:版本)?\s*cg(?:更新)?$/i);
    if (cgVerMatch) {
      return normalizeReply(await guideService.formatArtworkReply('cg', (cgVerMatch[1] || '').trim()));
    }
    if (/^(?:立绘更新|最新立绘|新立绘|查询立绘)$/.test(t)) {
      return normalizeReply(await guideService.formatArtworkReply('art', ''));
    }
    const artVerMatch = t.match(
      /^(?:查询)?\s*((?:先遣服|测试服)(?:\s*\d{1,2}\.\d{1,2})?(?:\s*beta\d*)?|\d{1,2}\.\d{1,2}(?:\s*(?:先遣服|测试服|beta\d*))?)\s*(?:版本)?\s*立绘(?:更新)?$/i,
    );
    if (artVerMatch) {
      return normalizeReply(await guideService.formatArtworkReply('art', (artVerMatch[1] || '').trim()));
    }

    // 9. 12 星灵配装图
    if (/^(?:配装|配装表|星灵配装|星灵配装表|配装列表)$/.test(t)) {
      return normalizeReply(await guideService.formatBuildReply(''));
    }
    const suffixBuild = t.match(/^([\u4e00-\u9fa5A-Za-z0-9·]{2,12}?)(?:配装(?:表|图)?|攻略)$/);
    if (suffixBuild && normalizeConstellation(suffixBuild[1])) {
      return normalizeReply(await guideService.formatBuildReply(suffixBuild[1].trim()));
    }

    // 10. 开源攻略知识库（公开 docs/guides/ + 私有 guild-data/guides/）
    if (/^(?:攻略目录|攻略库|攻略导航|攻略合集)$/.test(t)) {
      return normalizeReply(knowledgeService.formatMenuReply());
    }
    if (/^(?:萌新攻略|入坑攻略|新手攻略)$/.test(t)) {
      return normalizeReply(knowledgeService.formatDocOverviewReply('onboarding-and-return'));
    }
    if (/^(?:回坑攻略|回归攻略|老玩家回归|回归指引)$/.test(t)) {
      return normalizeReply(knowledgeService.formatSearchReply('老玩家回坑速查清单'));
    }
    const kbQueryMatch = t.match(/^(?:查攻略|攻略查询|搜攻略)(?:\s*(.*))$/) || t.match(/^攻略\s+(.+)$/);
    if (kbQueryMatch) {
      return normalizeReply(knowledgeService.formatSearchReply((kbQueryMatch[1] || '').trim()));
    }
    const glossaryMatch =
      t.match(/^(?:黑话|术语)$/) ||
      t.match(/^(?:黑话|术语)\s+(.+)$/) ||
      t.match(/^(?:查黑话|查术语)\s*(.*)$/);
    if (glossaryMatch) {
      return normalizeReply(knowledgeService.formatGlossaryReply((glossaryMatch[1] || '').trim()));
    }
    const videoMatch =
      t.match(/^(?:视频攻略|b站攻略|查视频)$/i) ||
      t.match(/^(?:视频攻略|b站攻略|查视频)\s+(.+)$/i);
    if (videoMatch) {
      return normalizeReply(knowledgeService.formatVideosReply((videoMatch[1] || '').trim()));
    }

    if (context.mentioned) {
      return normalizeReply('发送「群指令」可查看支持的指令列表。');
    }

    return null;
  }

  return {
    store,
    customRules,
    groupAdmin,
    societyService,
    miyousheService,
    equipService,
    upService,
    guideService,
    knowledgeService,
    handleMessage,
    handleGroupNotice,
    get helpText() {
      return buildGroupHelpText();
    },
  };
}
