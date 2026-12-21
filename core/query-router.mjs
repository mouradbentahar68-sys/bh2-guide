import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createGuideService } from './guide-service.mjs';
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
  const store = options.store || createKnowledgeStore({
    root: options.root || cfg.root,
    guildDataDir: options.guildDataDir || cfg.guildDataDir,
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

  function checkAdmin(context) {
    if (context.adapter === 'cli') return true;
    if (adminSet.size === 0) return true;
    return adminSet.has(String(context.userId || ''));
  }

  function buildGroupHelpText() {
    const lines = [
      '【群指令一览】',
      '· 水瓶配装 / 处女配装 … —— 12 星灵配装图（发「配装表」看列表）',
      '· 节奏榜 / 使魔link / 割草搭配 / 祈愿解析',
      '· 最新测评 / 测评 <装备名>',
      '· 垃圾屋                —— 最新垃圾屋推荐兑换表',
      '· 查询装备<装备名>      —— 查装备图鉴卡（多结果可按编号选择）',
    ];
    const customVisible = store.get().guild.commands
      .filter(c => !c.hidden && c.triggers?.length)
      .map(c => c.triggers[0]);
    if (customVisible.length > 0) {
      lines.push(`· 社团自定义：${[...new Set(customVisible)].join('、')}`);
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

    // 0. 装备查询 1 分钟内的编号选择（如直接发 "2"）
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

    // 1. 社团自定义指令最高优先级（支持自定义团规/团战作业，也支持覆盖「垃圾屋」「水瓶配装」等公共指令）
    const customHit = guideService.matchCustomCommand(t);
    if (customHit) {
      return normalizeReply(customHit);
    }

    // 2. 公开菜单「群指令」（不展示管理员专用的刷新攻略）
    if (/^群指令$/i.test(t) || ((hasPrefix || context.mentioned) && /^(?:群指令|help|帮助|指令)$/i.test(t))) {
      return normalizeReply(buildGroupHelpText());
    }

    // 3. 隐藏的管理员专用指令「刷新攻略」
    if (/^(?:刷新攻略|重载攻略)$/i.test(t)) {
      if (!checkAdmin(context)) {
        return null;
      }
      const snap = store.reload();
      let remoteNote = '';
      if (miyousheService) {
        try {
          await miyousheService.getTopicPost('tier', { force: true, maxImages: 0 });
          remoteNote = '，已同步米游社最新攻略列表';
        } catch {
          remoteNote = '（米游社远端刷新失败，保留本地缓存）';
        }
      }
      return normalizeReply(`已刷新配置（社团自定义指令 ${snap.guild.commands.length} 条）${remoteNote}。`);
    }

    // 4. 查询装备<装备名>（如「查询装备莱茵」「查询装备 水瓶β」）
    const equipMatch = t.match(/^查询装备\s*(.+)$/);
    if (equipMatch) {
      return handleEquipQuery(equipMatch[1], context);
    }

    // 5. 社区公开攻略：垃圾屋推荐表、节奏榜、使魔link、割草搭配、祈愿解析、装备测评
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

    // 6. 12 星灵配装图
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
    miyousheService,
    equipService,
    guideService,
    handleMessage,
    get helpText() {
      return buildGroupHelpText();
    },
  };
}
