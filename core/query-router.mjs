import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createGuideService } from './guide-service.mjs';

const HELP_TEXT = [
  '【崩坏学园2 攻略与社团助手 · 指令一览】',
  '· /查 <装备名或外号>  —— 查装备面板、技能与获取途径（例：/查 水瓶β）',
  '· /配装 [体系名]      —— 看体系核心、全套搭配与注意事项（例：/配装 水瓶）',
  '· /替代 <装备名>      —— 找缺限定时的平民/垃圾屋下位替代（例：/替代 黑天鹅）',
  '· /垃圾屋 [装备名]    —— 看共鸣屋 T1~T3 兑换推荐或查单件档位',
  '· /万神屋 [装备名]    —— 看万神屋推荐兑换名单',
  '· /机制 [link|池子|备用] —— 查使魔 Link 层数表与基础机制',
  '· /团规               —— 查看本社团团规（需挂载 guild-data）',
  '· /作业 [关卡号]      —— 查看本社团当期团战作业（需挂载 guild-data）',
  '· /问答 <关键词>      —— 查询社团自定义问答与公共入坑 FAQ',
].join('\n');

export function createAssistant(options = {}) {
  const cfg = getConfig();
  const store = options.store || createKnowledgeStore({
    root: options.root || cfg.root,
    guildDataDir: options.guildDataDir || cfg.guildDataDir,
  });
  const equipService = createEquipService({ store });
  const guideService = createGuideService({ store, equipService });
  const prefix = options.prefix ?? cfg.botPrefix ?? '/';
  const adminSet = new Set((options.adminUsers || cfg.botAdminUsers || []).map(String));

  function parseCommand(rawText, { mentioned = false } = {}) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return null;

    let body = trimmed;
    let hasExplicitPrefix = false;
    if (prefix && body.startsWith(prefix)) {
      body = body.slice(prefix.length).trim();
      hasExplicitPrefix = true;
    } else if (body.startsWith('/') || body.startsWith('#')) {
      body = body.slice(1).trim();
      hasExplicitPrefix = true;
    }

    if (!hasExplicitPrefix && !mentioned) {
      return { type: 'passive', text: trimmed };
    }

    const spaceIdx = body.search(/\s+/);
    const cmd = (spaceIdx < 0 ? body : body.slice(0, spaceIdx)).toLowerCase();
    const arg = spaceIdx < 0 ? '' : body.slice(spaceIdx + 1).trim();
    return { type: 'command', cmd, arg, rawBody: body };
  }

  /**
   * 处理一条消息；返回 null 表示不响应（群聊普通闲聊不刷屏），返回字符串表示回复内容。
   */
  function handleMessage(rawText, context = {}) {
    const parsed = parseCommand(rawText, { mentioned: Boolean(context.mentioned) });
    if (!parsed) return null;

    if (parsed.type === 'passive') {
      // 仅在显式开启被动关键词问答时触发，避免群内误触发
      if (context.allowPassiveQa) {
        const hit = guideService.matchQa(parsed.text);
        return hit ? hit.formatted : null;
      }
      return null;
    }

    const { cmd, arg, rawBody } = parsed;

    if (['help', '帮助', '菜单', '指令', '?'].includes(cmd)) {
      return HELP_TEXT;
    }
    if (['查', '装备', '图鉴', 'equip', 'dex'].includes(cmd)) {
      return equipService.formatLookupReply(arg);
    }
    if (['配装', '攻略', '体系', 'build'].includes(cmd)) {
      return guideService.formatBuildReply(arg);
    }
    if (['替代', '下位', '下位替代', '平替', 'alt'].includes(cmd)) {
      return guideService.formatAlternativeReply(arg);
    }
    if (['垃圾屋', '共鸣屋', 'shop', 'trash'].includes(cmd)) {
      return guideService.formatShopReply('garbage', arg);
    }
    if (['万神屋', 'mystery'].includes(cmd)) {
      return guideService.formatShopReply('mystery', arg);
    }
    if (['机制', 'mech'].includes(cmd)) {
      return guideService.formatMechanicsReply(arg);
    }
    if (['link', '使魔link', '特性链接'].includes(cmd)) {
      return guideService.formatMechanicsReply('link');
    }
    if (['团规', '社团规则', 'rules'].includes(cmd)) {
      return guideService.formatGuildRulesReply();
    }
    if (['作业', '团战', '团战作业', 'war'].includes(cmd)) {
      return guideService.formatWarAssignmentReply(arg);
    }
    if (['问答', 'qa', 'faq'].includes(cmd)) {
      if (!arg) return '用法：/问答 <问题关键词>，例如：/问答 团战时间、/问答 垃圾屋换什么';
      const hit = guideService.matchQa(arg);
      return hit ? hit.formatted : `未找到与「${arg}」相关的问答记录，可发 /帮助 查看全部指令。`;
    }
    if (['状态', 'status'].includes(cmd)) {
      const data = store.get();
      const guildName = data.guild.meta?.name || (data.guild.mounted ? '已挂载（未命名）' : '未挂载');
      return [
        '【bh2-guide 运行状态】',
        `· 社团私有库：${data.guild.mounted ? `已启用（${guildName}）` : '未挂载（仅使用公共攻略库）'}`,
        `· 已加载配装：${data.builds.length} 套（社团 ${data.builds.filter(b => b._source === 'guild').length} / 公共 ${data.builds.filter(b => b._source === 'public').length}）`,
        `· 已加载问答：${data.qa.length} 条｜合并别名：${Object.keys(data.aliases).length} 个`,
      ].join('\n');
    }
    if (['重载', 'reload'].includes(cmd)) {
      const sender = String(context.userId || '');
      const isLocalCli = context.adapter === 'cli';
      if (!isLocalCli && adminSet.size > 0 && !adminSet.has(sender)) {
        return '无权限：仅机器人管理员可执行 /重载。';
      }
      const snap = store.reload();
      return `已重新加载公共攻略库与社团数据（配装 ${snap.builds.length} 套，问答 ${snap.qa.length} 条）。`;
    }

    // 带前缀或被 @ 时，若不是固定指令词，优先查问答，再尝试当装备名/配装名兜底
    const qaHit = guideService.matchQa(rawBody);
    if (qaHit) return qaHit.formatted;

    if (context.mentioned) {
      return `没听懂「${rawBody}」，可以发 /帮助 查看支持的指令（如 /查 装备名、/配装 水瓶、/作业）。`;
    }
    return null;
  }

  return { store, equipService, guideService, handleMessage, helpText: HELP_TEXT };
}
