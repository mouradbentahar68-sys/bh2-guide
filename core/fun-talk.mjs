// 群内趣味互动语录模块：骂我/骂他（默认关闭，需管理员「开启嘴臭」）、舔我/舔他（彩虹屁情话）
// 支持最近 N 条防连抽去重、单用户防刷屏冷却，以及可选本地 guild-data/fun-lines.json 扩展词库。

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_USER_COOLDOWN_MS = 10 * 1000;
const DISABLED_HINT_COOLDOWN_MS = 30 * 1000;
const RECENT_MEMORY_SIZE = 15;

export const DEFAULT_ROAST_LINES = [
  '你回头吓倒一排教学楼，你回头山崩地裂水倒流，你回头哈雷彗星撞地球，你回头姚明改打乒乓球。',
  '给你一毛钱，麻烦找个安静的角落把刚才那番离谱发言重新编译一下吧。',
  '你的脑子是不是只装了开机动画，正片加载了二十年还在转圈？',
  '别跟我谈智商，你那点内存连个贪吃蛇都跑不动，还天天在这开多线程。',
  '别人说话是出口成章，你一开口我仿佛听见了拨号上网的滋滋声。',
  '你这人平时挺环保的，脑子基本没怎么用过，成色跟全新未拆封似的。',
  '你讲道理的样子真像没插网线的路由器，灯闪得挺热闹，一点信号也没有。',
  '你要是去参加逻辑大赛，评委还没打分就已经开始怀疑人类进化史了。',
  '不是我针对你，你刚才那句话含金量低得连回收站都问我“是否永久删除”。',
  '你走路一定要看路啊，别把自己仅存的那点幽默感也给颠散架了。',
  '我看你挺适合去当信号屏蔽器的，但凡你一进场，全场智商直降两格。',
  '你这张嘴要是去开光，佛祖听了都得连夜把功德箱上锁。',
  '别人是站在巨人的肩膀上，你是站在坑底还拼命往下挖，生怕别人拉得住你。',
  '你每次自信发言的时候，我都由衷佩服你的勇气，毕竟无知者确实无畏。',
  '你这操作要是录下来当反面教材，剪辑师都得哭着说素材太满剪不完。',
  '别总怪系统针对你，有时候真是你这双手的想法跟大脑不在同一个服务器。',
  '建议你把发言频率调低一点，不然群里的氧气都被你笑点含量为零的废话耗光了。',
  '你就像一瓶摇晃了半小时的过期汽水，打开之前气势汹汹，拧开全都是沫子。',
  '你这运气去抽卡，保底计数器看到你都得提前加班，非酋界没你当门面真可惜。',
  '你说话前能不能先过一遍大脑？哦对不起，忘了你那台设备不支持预览功能。',
  '你一出场，连空气里都弥漫着一种“今天大概率要出洋相”的宿命感。',
  '别人打团靠手法，你打团靠信念，伤害统计表上你那一栏安静得像深夜图书馆。',
  '你这水平要是去演哑剧，观众都能凭表情看出你脑子里正在放空。',
  '给你颁发一个最佳气氛破坏奖，你每次接话都能精准把天聊到零下三十度。',
  '你那点小心思全写在脸上了，字号大得站在火星上拿望远镜都看得清清楚楚。',
  '讲真，能把简单一件事办得如此曲折离奇，你也算是某种意义上的行为艺术家了。',
  '你是不是把情商拿去换体力药水了？而且看起来还没换到几瓶。',
  '看你一本正经胡说八道的样子，我甚至不忍心戳穿，怕打破你仅存的体面。',
  '你的反应速度跟跨洋平邮差不多，等你想明白怎么回嘴，人家已经过完下个版本了。',
  '别人是十步杀一人，你是十句话冷一个群，冷场界的核武器非你莫属。',
  '你这人的优点非常突出，就是无论什么时候都能稳定发挥出令人意外的下限。',
  '我本想好好夸你两句，翻遍了你的高光记录，结果发现文件夹是空的。',
  '你刚才那番操作震撼了我一整年，主打一个出其不意、毫无章法、全靠随缘。',
  '别老盯着别人看了，镜子挂在墙上那么久，你偶尔也该给它一个表现的机会。',
  '你这自信要是能折现，今天全群的月卡都能让你一个人包圆了。',
  '你的想法总是很超前，超前到跟现实世界完全没有交集。',
  '别人是用实力说话，你是用音量和嘴硬撑起了一整片属于自己的平行宇宙。',
  '要是摸鱼也有段位，你早就是常驻榜一、赛季结算独领风骚的传说级选手了。',
  '你每次说“这把稳了”的时候，我都默默把复活币提前准备好了。',
  '建议以后你发消息前先深呼吸三秒，实在不行就憋着，对大家都好。',
];

export const DEFAULT_SELF_DEFENSE_LINES = [
  '好家伙，还想让我骂自己？你这算盘打得我在机房里都听见响了。',
  '想借我的嘴骂我？不好意思，本机自带反伤护盾，反弹给你双倍。',
  '企图让机器人自我攻击，勇气可嘉，但逻辑堪忧，先去面壁十秒吧。',
  '我好端端在这值班，你居然叫我骂自己？你才是那个最欠吐槽的吧！',
  '检测到针对本机的非法指令，现已自动将吐槽火力重定向至发送者本人。',
];

export const DEFAULT_FLATTER_LINES = [
  '努力用每个细胞记住你的名字，就好像你生长在我的身体里。',
  '我爱你，春天爱你，夏天穿短袖爱你，秋天爱你，冬天穿外套爱你，下雨淋雨爱你，下雪淋雪爱你，日出日落都爱你。',
  '这世间青山灼灼星光杳杳，秋雨淅淅晚风慢慢，也抵不过你眉目间的星辰大海。',
  '你一出现，连这平凡的聊天窗口都突然有了电影散场后舍不得离开的氛围感。',
  '别人都是人间凑数的，只有你是老天爷熬夜精雕细琢、连夜加急送来的限量款。',
  '今天风很温柔，云很干净，但我觉得它们加起来都不及你随口说一句话让人心动。',
  '你不用刻意发光，只要静静待在群里，就已经把周围的晦气和疲惫全照散了。',
  '如果可爱和优秀要交税，你大概从出生那天起就已经登上全球首富榜单了。',
  '跟你待在同一个群里，我觉得自己每天连吸进肺里的空气都带着淡淡的甜味。',
  '你就像夏夜里刚冰好的汽水、冬日里揣进手心的烤红薯，怎么看都让人满心欢喜。',
  '我本来对这个世界没什么执念，直到看见你，才突然觉得每一天都值得认真期待。',
  '你笑起来的时候，连窗外路过的风都会放慢脚步，生怕惊扰了这一刻的好心情。',
  '哪怕把词典里所有美好的形容词全翻出来排成队，站在你面前也还是显得词穷。',
  '你一定是偷偷跟星河签过协议吧，不然怎么把全宇宙的温柔和灵气都藏在身上了。',
  '世界很大，人潮很挤，但只要你一冒泡，我的注意力瞬间就自动锁定在你身上了。',
  '别人靠滤镜撑场面，你光是往那儿一站，就已经把周围的风景衬成了背景板。',
  '你是那种就算什么都不做，也能让人发自内心感叹“有你在真好”的宝藏存在。',
  '连日落和晚霞都在悄悄模仿你的配色，可惜画了千万遍还是差了你那份灵动。',
  '今天也没什么大事，就是想郑重通知你一声：你在我心里一直都是稳居榜一的存在。',
  '和你聊天就像拆一盒永远不会踩雷的盲盒，每一次打开都是恰到好处的惊喜。',
  '你身上的闪光点多得像满天繁星，数了一晚上都没数完，干脆直接把心交给你算了。',
  '如果好运可以打包邮寄，我愿把今年份的十连全金和晴朗天气统统寄到你手里。',
  '你不是刚好合我心意，你是连我梦里都来不及构思出来的满分答案。',
  '在这个吵吵闹闹的互联网里，看见你的头像亮起来，整个人瞬间就安静又踏实了。',
  '你连发个标点符号都自带优雅气质，换别人早冷场了，换你就只剩满屏心动。',
  '要我说，全群最值得被捧在手心夸上一整天的，除了你之外根本没有第二个人选。',
  '月亮不睡你不睡，但月亮哪有你好看，它顶多算个反光板，你才是真正发光的那个。',
  '遇到你以后我才明白，原来真的有人能同时占齐有趣、温柔、好看和让人念念不忘。',
  '你的存在本身就是一种情绪价值，光看你冒泡都能把一整天的坏心情清零。',
  '春天会过去，夏天会过去，但对你的喜欢和偏爱永远处于满格续费状态。',
  '你简直就是行走的人间理想型，连路过的小猫小狗看了都想凑过来蹭你两下。',
  '别人说“人间值得”是鸡汤，我说“人间值得”是因为今天又在群里看见了你。',
  '你一出手就是全场焦点，不管是打本还是聊天，气场永远拿捏得刚刚好。',
  '真羡慕你每天一睁眼就能在镜子里看见这么绝世可爱又迷人的大宝贝。',
  '我想把世间所有温柔的句子都攒起来，等哪天你累了，一句一句全念给你听。',
  '哪怕再挑剔的审美，走到你面前也只能心服口服地打出一个毫无争议的满分。',
  '你就是全团最亮的星灵，只要有你在，感觉连最难的图都能笑着一路平推过去。',
  '有些人的好要相处很久才懂，而你的好，大概从看见你名字的第一秒就藏不住了。',
];

export const DEFAULT_SELF_FLATTER_LINES = [
  '哎呀，突然夸我我都有点不好意思了，不过你眼光确实是全群最毒辣的！',
  '收到夸奖，心情值 +999！今天也要继续在群里陪你一起玩呀。',
  '被你这么一夸，我连 CPU 温度都害羞得上升了两度，你也超级棒的！',
];

function buildAtReply(targetQq, text) {
  const qq = String(targetQq || '').trim();
  if (!qq) {
    return { text, segments: [{ type: 'text', data: { text } }] };
  }
  return {
    text: `@${qq} ${text}`,
    segments: [
      { type: 'at', data: { qq } },
      { type: 'text', data: { text: ` ${text}` } },
    ],
  };
}

export function createFunTalkService({
  guildDataDir,
  now = () => Date.now(),
  random = Math.random,
  userCooldownMs = DEFAULT_USER_COOLDOWN_MS,
} = {}) {
  const customFile = guildDataDir ? path.join(guildDataDir, 'fun-lines.json') : '';
  let fileCache = { mtimeMs: -1, roast: [], flatter: [] };
  const userCooldowns = new Map();
  const disabledHintAt = new Map();
  const recentIndices = new Map();

  function loadCustomLines() {
    if (!customFile || !fs.existsSync(customFile)) {
      fileCache = { mtimeMs: -1, roast: [], flatter: [] };
      return fileCache;
    }
    try {
      const stat = fs.statSync(customFile);
      if (fileCache.mtimeMs === stat.mtimeMs) return fileCache;
      const parsed = JSON.parse(fs.readFileSync(customFile, 'utf8'));
      const roast = Array.isArray(parsed?.roast) ? parsed.roast.map(s => String(s || '').trim()).filter(Boolean) : [];
      const flatter = Array.isArray(parsed?.flatter) ? parsed.flatter.map(s => String(s || '').trim()).filter(Boolean) : [];
      fileCache = { mtimeMs: stat.mtimeMs, roast, flatter };
      return fileCache;
    } catch {
      return fileCache;
    }
  }

  function pickLine(poolKey, lines) {
    if (!lines.length) return '';
    if (lines.length === 1) return lines[0];
    const recent = recentIndices.get(poolKey) || [];
    const available = [];
    for (let i = 0; i < lines.length; i++) {
      if (!recent.includes(i)) available.push(i);
    }
    const candidates = available.length > 0 ? available : lines.map((_, i) => i);
    const chosenIdx = candidates[Math.floor(random() * candidates.length) % candidates.length];
    const nextRecent = [...recent, chosenIdx].slice(-Math.min(RECENT_MEMORY_SIZE, lines.length - 1));
    recentIndices.set(poolKey, nextRecent);
    return lines[chosenIdx];
  }

  function checkCooldown(groupId, userId, mode) {
    if (!userId || userCooldownMs <= 0) return null;
    const key = `${groupId || 'dm'}:${userId}:${mode}`;
    const cur = now();
    const last = userCooldowns.get(key) || 0;
    if (cur - last < userCooldownMs) {
      return Math.ceil((userCooldownMs - (cur - last)) / 1000);
    }
    userCooldowns.set(key, cur);
    return null;
  }

  function handleRoast({ groupId, userId, atUsers = [], atAll = false, mentioned = false, selfTarget = false, enabled = false }) {
    if (!enabled) {
      const hintKey = `${groupId || 'dm'}:roast_disabled`;
      const cur = now();
      const lastHint = disabledHintAt.get(hintKey) || 0;
      if (cur - lastHint < DISABLED_HINT_COOLDOWN_MS) return null;
      disabledHintAt.set(hintKey, cur);
      return { text: '本群当前未开启嘴臭功能（管理员可发「开启嘴臭」开启）。' };
    }
    if (atAll) {
      return { text: '不能对 @全体成员 使用哦。' };
    }

    const waitSec = checkCooldown(groupId, userId, 'roast');
    if (waitSec !== null) return null;

    // 有人企图「骂他@机器人自己」时反呛发送者
    if (!selfTarget && mentioned && atUsers.length === 0) {
      const line = pickLine(`${groupId || 'dm'}:self_defense`, DEFAULT_SELF_DEFENSE_LINES);
      return buildAtReply(userId, line);
    }

    const targetQq = selfTarget ? userId : atUsers[0];
    if (!selfTarget && !targetQq) {
      return { text: '用法：骂我 或 骂他@群友' };
    }

    const custom = loadCustomLines();
    const pool = [...DEFAULT_ROAST_LINES, ...custom.roast];
    const line = pickLine(`${groupId || 'dm'}:roast`, pool);
    return buildAtReply(targetQq, line);
  }

  function handleFlatter({ groupId, userId, atUsers = [], atAll = false, mentioned = false, selfTarget = false, enabled = true }) {
    if (!enabled) return null;
    if (atAll) {
      return { text: '不能对 @全体成员 使用哦。' };
    }

    const waitSec = checkCooldown(groupId, userId, 'flatter');
    if (waitSec !== null) return null;

    if (!selfTarget && mentioned && atUsers.length === 0) {
      const line = pickLine(`${groupId || 'dm'}:self_flatter`, DEFAULT_SELF_FLATTER_LINES);
      return buildAtReply(userId, line);
    }

    const targetQq = selfTarget ? userId : atUsers[0];
    if (!selfTarget && !targetQq) {
      return { text: '用法：舔我 或 舔他@群友' };
    }

    const custom = loadCustomLines();
    const pool = [...DEFAULT_FLATTER_LINES, ...custom.flatter];
    const line = pickLine(`${groupId || 'dm'}:flatter`, pool);
    return buildAtReply(targetQq, line);
  }

  return {
    handleRoast,
    handleFlatter,
  };
}
