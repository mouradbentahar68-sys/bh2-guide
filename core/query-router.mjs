import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createGuideService } from './guide-service.mjs';
import { createMiyousheService, normalizeConstellation } from './miyoushe-service.mjs';
import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';

const HELP_TEXT = [
  '【崩坏学园2 攻略与社团助手 · 指令一览（无需加 /，直接发即可）】',
  '· 水瓶配装 / 处女配装 … —— 12星灵配装图（社团有定制时优先发社团版，其余自动调泥头车最新攻略）',
  '· 配装表                —— 查看全部可查星灵与社团特调列表',
  '· 节奏榜 / 使魔link / 割草搭配 / 祈愿解析 / 最新测评 —— 调泥头车最新专题图',
  '· 黑天鹅替代 / 冰饮下位  —— 找缺限定时的平民/垃圾屋下位替代',
  '· 垃圾屋 [装备名]       —— 看共鸣屋 T1~T3 兑换推荐或查单件档位',
  '· 万神屋 [装备名]       —— 看万神屋推荐兑换名单',
  '· 查 <装备名或外号>     —— 支持外号查满破技能与获取池（避让搞事bot的「装备卡」）',
  '· link数值 / 机制 备用   —— 查使魔特性链接 1~15 层精确数值与机制',
  '· 团规 / 团战作业 [关卡] —— 查看本社团团规与当期团战作业',
  '· 攻略帮助 / 刷新攻略   —— 查看本菜单 / 管理员热刷新社团与米游社缓存',
].join('\n');

// 明确避让群内「搞事bot」原有指令，同群共存时不抢话、不重复回复
const GAOSHI_BOT_RE = /^(?:装备卡\S+|查询装备\s*\S+|查询\S*玩家\S*|查询\s*\[CQ:at|绑定\S*玩家\S*|(?:公主|魔女|魔法少女|梦想)(?:十连|百连)|启用\S+|禁用\S+|禁言\S*|闭嘴\S*|manosaba\b)/i;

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
  const guideService = createGuideService({ store, equipService, miyousheService });
  const prefix = options.prefix ?? cfg.botPrefix ?? '';
  const adminSet = new Set((options.adminUsers || cfg.botAdminUsers || []).map(String));

  function checkAdmin(context) {
    const isLocalCli = context.adapter === 'cli';
    if (isLocalCli) return true;
    if (adminSet.size === 0) return true;
    return adminSet.has(String(context.userId || ''));
  }

  /**
   * 尝试把无前缀口令（如「水瓶配装」「黑天鹅替代」「节奏榜」「垃圾屋」）解析成标准动作。
   * 严格全词/句式匹配，保证日常闲聊（如「今天水瓶打得好爽」「刚逛了垃圾屋」）绝不误触发。
   */
  function matchNaturalCommand(text, { hasPrefix = false, mentioned = false } = {}) {
    const t = text.trim();
    if (!t) return null;

    // 1. 无前缀且未 @ 本 bot 时，主动避让搞事bot指令
    if (!hasPrefix && !mentioned && GAOSHI_BOT_RE.test(t)) {
      return null;
    }

    // 2. 帮助 / 状态 / 重载
    if (/^(?:攻略帮助|社团帮助|助手帮助|bot帮助)$/i.test(t) || ((hasPrefix || mentioned) && /^(?:help|帮助|菜单|指令|\?)$/i.test(t))) {
      return { action: 'help' };
    }
    if (/^(?:攻略状态|助手状态)$/i.test(t) || ((hasPrefix || mentioned) && /^(?:状态|status)$/i.test(t))) {
      return { action: 'status' };
    }
    if (/^(?:重载攻略|刷新攻略|刷新泥头车)$/i.test(t) || ((hasPrefix || mentioned) && /^(?:重载|刷新|reload)$/i.test(t))) {
      return { action: 'reload', forceRemote: /刷新/.test(t) };
    }

    // 3. 泥头车专题攻略（节奏榜 / 使魔link / 割草搭配 / 祈愿解析 / 测评）
    if (/^(?:星灵)?节奏榜$/.test(t)) {
      return { action: 'topic', key: 'tier' };
    }
    if (/^(?:使魔\s*link(?:\s*搭配)?|link\s*搭配|link\s*表)$/i.test(t)) {
      return { action: 'topic', key: 'link' };
    }
    if (/^(?:割草搭配|割草配装|割草攻略|割草一图流)$/.test(t)) {
      return { action: 'topic', key: 'mow' };
    }
    if (/^(?:祈愿解析|当期祈愿)$/.test(t)) {
      return { action: 'topic', key: 'wish' };
    }
    const reviewMatch = t.match(/^(?:最新测评|装备测评)(?:\s+(.+))?$/) || t.match(/^测评\s+(.+)$/);
    if (reviewMatch) {
      return { action: 'review', arg: (reviewMatch[1] || '').trim() };
    }

    // 4. 配装总览 & 「XX配装」自然口令（如：水瓶配装、处女配装、水瓶座攻略、配装 水瓶）
    if (/^(?:配装|配装表|星灵配装|星灵配装表|配装列表)$/.test(t)) {
      return { action: 'build', arg: '' };
    }
    const prefixBuild = t.match(/^(?:配装|攻略|体系|build)\s+(.+)$/i);
    if (prefixBuild) {
      return { action: 'build', arg: prefixBuild[1].trim() };
    }
    const suffixBuild = t.match(/^([\u4e00-\u9fa5A-Za-z0-9·]{2,12}?)(?:配装(?:表|图)?|攻略)$/);
    if (suffixBuild) {
      const target = suffixBuild[1].trim();
      // 只有当目标是 12 星灵之一，或命中本地/社团已收录的配装关键词时才触发，避免“主线攻略”“活动攻略”误触发
      if (normalizeConstellation(target) || guideService.findBuilds(target).length > 0) {
        return { action: 'build', arg: target };
      }
    }

    // 5. 下位替代（「黑天鹅替代」「冰饮下位」「替代 黑天鹅」）
    const prefixAlt = t.match(/^(?:替代|下位|下位替代|平替|alt)\s+(.+)$/i);
    if (prefixAlt) {
      return { action: 'alt', arg: prefixAlt[1].trim() };
    }
    const suffixAlt = t.match(/^([^\s，。！？?!,]{1,18}?)(?:下位替代|下位|替代|平替)$/);
    if (suffixAlt && !/[吗呢吧啊呀么啥谁哪]/.test(suffixAlt[1])) {
      return { action: 'alt', arg: suffixAlt[1].trim() };
    }

    // 6. 垃圾屋（共鸣屋）与万神屋
    const trashMatch = t.match(/^(?:垃圾屋|共鸣屋)(?:推荐|兑换|兑换表)?(?:\s+(.+))?$/) ||
      ((hasPrefix || mentioned) && t.match(/^(?:shop|trash)(?:\s+(.+))?$/i));
    if (trashMatch) {
      return { action: 'shop', shopType: 'garbage', arg: (trashMatch[1] || '').trim() };
    }
    const mysteryMatch = t.match(/^万神屋(?:推荐|兑换|兑换表)?(?:\s+(.+))?$/) ||
      ((hasPrefix || mentioned) && t.match(/^mystery(?:\s+(.+))?$/i));
    if (mysteryMatch) {
      return { action: 'shop', shopType: 'mystery', arg: (mysteryMatch[1] || '').trim() };
    }

    // 7. 机制与 Link 层数数值表
    if (/^(?:link\s*(?:数值|层数)|特性链接)$/i.test(t) || ((hasPrefix || mentioned) && /^link$/i.test(t))) {
      return { action: 'mech', arg: 'link' };
    }
    const mechMatch = t.match(/^(?:机制|mech)(?:\s+(.+))?$/i);
    if (mechMatch && (hasPrefix || mentioned || mechMatch[1])) {
      return { action: 'mech', arg: (mechMatch[1] || '').trim() };
    }

    // 8. 查装备词条（无前缀时要求 `查 <装备>` 带空格或 `查词条/查技能`，避开搞事bot的「查询装备」「装备卡」）
    const equipMatch =
      t.match(/^(?:查词条|查技能)\s*(.+)$/) ||
      t.match(/^查\s+(.+)$/) ||
      ((hasPrefix || mentioned) && t.match(/^(?:查|装备|图鉴|equip|dex)\s*(.*)$/i));
    if (equipMatch) {
      return { action: 'equip', arg: (equipMatch[1] || '').trim() };
    }

    // 9. 社团团规与团战作业
    if (/^(?:团规|社团规则|rules)$/i.test(t)) {
      return { action: 'rules' };
    }
    const warMatch = t.match(/^(?:团战作业|本期作业|社团作业|作业|团战|war)(?:\s+([\d一二三四五a-zA-Z][\S]*))?$/i);
    if (warMatch) {
      // 无前缀单发“团战”两个字太宽泛，要求写“团战作业/本期作业/作业”或带关卡号
      if (!hasPrefix && !mentioned && /^团战$/i.test(t)) return null;
      return { action: 'war', arg: (warMatch[1] || '').trim() };
    }

    // 10. 问答查询：显式「问答 xxx」，或整句话精确命中问答触发词（社团 qa.json 优先）
    const qaCmd = t.match(/^(?:问答|qa|faq)\s*(.*)$/i);
    if (qaCmd && (hasPrefix || mentioned || qaCmd[1])) {
      return { action: 'qa', arg: (qaCmd[1] || '').trim(), exactOnly: false };
    }

    // 无前缀整句精确匹配问答关键词（如社团配置的「团战时间」「请假」）
    const exactQa = guideService.matchQa(t, { exactOnly: true });
    if (exactQa) {
      return { action: 'qaHit', hit: exactQa };
    }

    if (hasPrefix || mentioned) {
      const fuzzyQa = guideService.matchQa(t, { exactOnly: false });
      if (fuzzyQa) return { action: 'qaHit', hit: fuzzyQa };
      if (mentioned) return { action: 'unknown', raw: t };
    }

    return null;
  }

  /**
   * 异步处理一条群聊/私聊消息：
   * - 返回 null 表示不响应（避免闲聊刷屏或与搞事bot抢话）
   * - 返回 { text: string, images: Array<{ mime, base64?, url?, localPath? }> }
   */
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

    // 若管理员显式配置了非空 BOT_PREFIX（如强制要求 /），且消息没带前缀也没 @bot，则不触发
    if (prefix && !hasPrefix && !context.mentioned) {
      return null;
    }

    const matched = matchNaturalCommand(body, {
      hasPrefix,
      mentioned: Boolean(context.mentioned),
    });
    if (!matched) return null;

    switch (matched.action) {
      case 'help':
        return normalizeReply(HELP_TEXT);
      case 'equip':
        return normalizeReply(equipService.formatLookupReply(matched.arg));
      case 'build':
        return normalizeReply(await guideService.formatBuildReply(matched.arg));
      case 'topic':
        return normalizeReply(await guideService.formatMiyousheTopicReply(matched.key));
      case 'review':
        return normalizeReply(await guideService.formatReviewReply(matched.arg));
      case 'alt':
        return normalizeReply(guideService.formatAlternativeReply(matched.arg));
      case 'shop':
        return normalizeReply(guideService.formatShopReply(matched.shopType, matched.arg));
      case 'mech':
        return normalizeReply(guideService.formatMechanicsReply(matched.arg));
      case 'rules':
        return normalizeReply(guideService.formatGuildRulesReply());
      case 'war':
        return normalizeReply(guideService.formatWarAssignmentReply(matched.arg));
      case 'qa': {
        if (!matched.arg) return normalizeReply('用法：问答 <关键词>，例如：问答 团战时间、问答 垃圾屋换什么');
        const hit = guideService.matchQa(matched.arg, { exactOnly: false });
        return normalizeReply(hit ? hit.formatted : `未找到与「${matched.arg}」相关的问答记录，可发「攻略帮助」查看全部口令。`);
      }
      case 'qaHit':
        return normalizeReply(matched.hit.formatted);
      case 'status': {
        const data = store.get();
        const guildName = data.guild.meta?.name || (data.guild.mounted ? '已挂载（未命名）' : '未挂载');
        return normalizeReply([
          '【bh2-guide 运行状态】',
          `· 触发模式：${prefix ? `前缀 "${prefix}"` : '无前缀自然口令（兼容搞事bot同群共存）'}`,
          `· 社团私有库：${data.guild.mounted ? `已启用（${guildName}）` : '未挂载（仅使用泥头车与公共攻略库）'}`,
          `· 本地/社团配装：${data.builds.length} 套（社团 ${data.builds.filter(b => b._source === 'guild').length} / 公共 ${data.builds.filter(b => b._source === 'public').length}）`,
          `· 已加载问答：${data.qa.length} 条｜合并别名：${Object.keys(data.aliases).length} 个`,
        ].join('\n'));
      }
      case 'reload': {
        if (!checkAdmin(context)) {
          return normalizeReply('无权限：仅机器人管理员可执行重载/刷新。');
        }
        const snap = store.reload();
        let remoteNote = '';
        if (matched.forceRemote && miyousheService) {
          try {
            await miyousheService.getTopicPost('tier', { force: true, maxImages: 0 });
            remoteNote = '，并已同步米游社泥头车最新帖子列表';
          } catch {
            remoteNote = '（米游社远端刷新失败，继续使用本地缓存）';
          }
        }
        return normalizeReply(`已重新加载社团与本地数据（配装 ${snap.builds.length} 套，问答 ${snap.qa.length} 条）${remoteNote}。`);
      }
      case 'unknown':
        return normalizeReply(`没听懂「${matched.raw}」，可发「攻略帮助」查看支持的口令（如：水瓶配装、节奏榜、黑天鹅替代、团战作业）。`);
      default:
        return null;
    }
  }

  return {
    store,
    miyousheService,
    equipService,
    guideService,
    handleMessage,
    helpText: HELP_TEXT,
  };
}
