import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createGuideService } from './guide-service.mjs';
import { createCustomRuleStore, parseRuleCommand } from './custom-rules.mjs';
import { createMiyousheService, normalizeConstellation } from './miyoushe-service.mjs';

const SELECTION_TTL_MS = 60 * 1000; // 装备编号选择 1 分钟内有效

// 避让群内其他机器人的抽卡/玩家绑定/群管指令格式
const EXTERNAL_BOT_RE = /^(?:装备卡\S+|查询\S*玩家\S*|查询\s*\[CQ:at|绑定\S*玩家\S*|(?:公主|魔女|魔法少女|梦想)(?:十连|百连)|启用\S+|禁用\S+|禁言\S*|闭嘴\S*|manosaba\b)/i;

export function normalizeReply(reply) {
  if (!reply) return null;
  if (typeof reply === 'string') {
    return { text: reply, images: [] };
  }
  return {
    text: String(reply.text || ''),
    images: Array.isArray(reply.images) ? reply.images : [],
  };
}

export function createAssistant(options = {}) {
  const cfg = getConfig();
  const guildDataDir = options.guildDataDir || cfg.guildDataDir;
  const store = options.store || createKnowledgeStore({
    root: options.root || cfg.root,
    guildDataDir,
  });
  const customRules = options.customRules || createCustomRuleStore({
    guildDataDir: store.guildDataDir,
    onebotWsUrl: options.onebotWsUrl ?? cfg.onebotWsUrl,
    imageFetcher: options.imageFetcher,
  });
  const miyousheService = options.miyousheService ?? createMiyousheService({
    root: options.root || cfg.root,
    cacheDir: options.miyousheCacheDir,
  });
  const equipService = createEquipService({ store });
  const guideService = createGuideService({ store, miyousheService });
  const prefix = options.prefix ?? cfg.botPrefix ?? '';
  const adminSet = new Set((options.adminUsers || cfg.botAdminUsers || []).map(String));
  const nowFn = options.now || (() => Date.now());

  // key: `${adapter}:${groupId}:${userId}` -> { items, expiresAt }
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
      '· 节奏榜 / 使魔link / 割草搭配 / 祈愿解析',
      '· 最新测评 / 测评 <装备名>',
      '· 垃圾屋                —— 最新垃圾屋推荐兑换表',
      '· 查询装备<装备名>      —— 查装备图鉴卡（多结果可按编号选择）',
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

  async function handleEquipQuery(rawKeyword, context) {
    const keyword = String(rawKeyword || '').trim();
    if (!keyword) {
      return normalizeReply('用法：查询装备<装备名>，例如：查询装备莱茵');
    }

    const candidates = equipService.searchCandidates(keyword, { limit: 30 });
    if (candidates.length === 0) {
      return normalizeReply(`未找到与「${keyword}」相关的装备。`);
    }
    if (candidates.length === 1) {
      pendingSelections.delete(sessionKeyOf(context));
      return normalizeReply(await equipService.renderDetailReply(candidates[0]));
    }

    const now = nowFn();
    pruneExpiredSelections(now);
    pendingSelections.set(sessionKeyOf(context), {
      items: candidates,
      expiresAt: now + SELECTION_TTL_MS,
    });
    return normalizeReply(equipService.renderCandidateListReply(candidates));
  }

  async function handleMessage(rawText, context = {}) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return null;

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
    // 必须最先判断，否则修改或删除已存在的关键词规则时会被旧规则自身拦截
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

    // 1. 装备查询 1 分钟内的编号选择（如直接发 "2"）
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

    // 2. 公开菜单「群指令」与隐藏管理员指令「刷新攻略」（受保护，不被自定义关键词劫持）
    if (/^群指令$/i.test(t) || ((hasPrefix || context.mentioned) && /^(?:群指令|help|帮助|指令)$/i.test(t))) {
      return normalizeReply(buildGroupHelpText(context.groupId));
    }

    if (/^(?:刷新攻略|重载攻略)$/i.test(t)) {
      if (!checkAdmin(context)) {
        return null;
      }
      const snap = store.reload();
      const chatList = customRules.reload();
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
        `已刷新配置（群聊规则 ${chatList.length} 条，本地配置 ${snap.guild.commands.length} 条）${remoteNote}。`,
      );
    }

    // 3. 精确自定义指令（群内「有人发A你回B」优先，其次本地 guild-data/ 同名图与 commands.json）
    const exactChatHit = customRules.matchExact(context.groupId, t);
    if (exactChatHit) {
      return normalizeReply(exactChatHit);
    }
    const customFileHit = guideService.matchCustomCommand(t);
    if (customFileHit) {
      return normalizeReply(customFileHit);
    }

    // 4. 查询装备<装备名>（放在包含匹配前，避免设了装备名关键词后无法查该装备图鉴卡）
    const equipMatch = t.match(/^查询装备\s*(.+)$/);
    if (equipMatch) {
      return handleEquipQuery(equipMatch[1], context);
    }

    // 5. 关键词包含匹配规则（群内「有人发关键词A你回B」，可覆盖垃圾屋、星灵配装等公共攻略）
    const keywordChatHit = customRules.matchKeyword(context.groupId, t);
    if (keywordChatHit) {
      return normalizeReply(keywordChatHit);
    }

    // 6. 社区公开攻略：垃圾屋推荐表、节奏榜、使魔link、割草搭配、祈愿解析、装备测评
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

    // 7. 12 星灵配装图
    if (/^(?:配装|配装表|星灵配装|星灵配装表|配装列表)$/.test(t)) {
      return normalizeReply(await guideService.formatBuildReply(''));
    }
    const suffixBuild = t.match(/^([\u4e00-\u9fa5A-Za-z0-9·]{2,12}?)(?:配装(?:表|图)?|攻略)$/);
    if (suffixBuild && normalizeConstellation(suffixBuild[1])) {
      return normalizeReply(await guideService.formatBuildReply(suffixBuild[1].trim()));
    }

    if (context.mentioned) {
      return normalizeReply('发送「群指令」可查看支持的指令列表。');
    }

    return null;
  }

  return {
    store,
    customRules,
    miyousheService,
    equipService,
    guideService,
    handleMessage,
    get helpText() {
      return buildGroupHelpText();
    },
  };
}
