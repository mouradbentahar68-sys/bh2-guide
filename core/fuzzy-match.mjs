import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';

// 基于 ICU zh-CN-u-co-pinyin 排序对 U+4E00..U+9FA5 全量 20902 汉字生成的精确拼音区间锚点（零第三方依赖）
const PINYIN_ANCHOR_RAW =
  '吖:a|哎:ai|安:an|肮:ang|凹:ao|丷:ba|挀:bai|扳:ban|邦:bang|勹:bao|卑:bei|奔:ben|伻:beng|屄:bi|边:bian|灬:biao|憋:bie|汃:bin|冫:bing|癶:bo|峬:bu|' +
  '嚓:ca|偲:cai|参:can|仓:cang|撡:cao|冊:ce|嵾:cen|曽:ceng|叉:cha|芆:chai|辿:chan|伥:chang|抄:chao|车:che|抻:chen|阷:cheng|吃:chi|充:chong|抽:chou|出:chu|歘:chua|揣:chuai|巛:chuan|刅:chuang|吹:chui|旾:chun|逴:chuo|呲:ci|匆:cong|凑:cou|粗:cu|汆:cuan|崔:cui|邨:cun|搓:cuo|' +
  '咑:da|呆:dai|丹:dan|当:dang|刀:dao|嘚:de|扥:den|灯:deng|氐:di|嗲:dia|敁:dian|刁:diao|爹:die|丁:ding|丟:diu|东:dong|吺:dou|厾:du|耑:duan|垖:dui|吨:dun|多:duo|' +
  '妸:e|诶:ei|奀:en|鞥:eng|儿:er|' +
  '发:fa|帆:fan|匚:fang|飞:fei|分:fen|丰:feng|覅:fiao|仏:fo|紑:fou|夫:fu|' +
  '旮:ga|侅:gai|甘:gan|冈:gang|皋:gao|戈:ge|给:gei|根:gen|刯:geng|工:gong|勾:gou|估:gu|瓜:gua|乖:guai|关:guan|光:guang|归:gui|丨:gun|呙:guo|' +
  '哈:ha|咍:hai|佄:han|夯:hang|茠:hao|诃:he|黒:hei|拫:hen|亨:heng|噷:hm|叿:hong|齁:hou|乎:hu|花:hua|怀:huai|欢:huan|巟:huang|灰:hui|昏:hun|吙:huo|' +
  '丌:ji|加:jia|戋:jian|江:jiang|艽:jiao|阶:jie|巾:jin|坕:jing|冂:jiong|丩:jiu|凥:ju|姢:juan|噘:jue|军:jun|' +
  '咔:ka|开:kai|刊:kan|忼:kang|尻:kao|匼:ke|剋:kei|肎:ken|劥:keng|空:kong|抠:kou|扝:ku|夸:kua|蒯:kuai|宽:kuan|匡:kuang|亏:kui|坤:kun|扩:kuo|' +
  '垃:la|来:lai|兰:lan|啷:lang|捞:lao|仂:le|勒:lei|崚:leng|哩:li|俩:lia|奁:lian|良:liang|撩:liao|毟:lie|拎:lin|伶:ling|溜:liu|囖:lo|龙:long|瞜:lou|噜:lu|娈:luan|掠:lue|抡:lun|啰:luo|' +
  '呣:m|妈:ma|埋:mai|嫚:man|牤:mang|猫:mao|嚒:me|呅:mei|椚:men|擝:meng|咪:mi|宀:mian|喵:miao|乜:mie|民:min|名:ming|谬:miu|摸:mo|哞:mou|毪:mu|' +
  '拏:na|腉:nai|囡:nan|囔:nang|孬:nao|疒:ne|娞:nei|恁:nen|能:neng|嗯:ng|妮:ni|拈:nian|娘:niang|鸟:niao|捏:nie|囜:nin|宁:ning|妞:niu|农:nong|羺:nou|奴:nu|奻:nuan|疟:nue|黁:nun|郍:nuo|' +
  '喔:o|讴:ou|' +
  '妑:pa|拍:pai|眅:pan|乓:pang|抛:pao|呸:pei|喷:pen|匉:peng|丕:pi|囨:pian|剽:piao|氕:pie|姘:pin|乒:ping|钋:po|剖:pou|仆:pu|' +
  '七:qi|掐:qia|千:qian|呛:qiang|悄:qiao|苆:qie|亲:qin|靑:qing|卭:qiong|丘:qiu|区:qu|奍:quan|炔:que|夋:qun|' +
  '呥:ran|穣:rang|娆:rao|惹:re|人:ren|扔:reng|日:ri|戎:rong|厹:rou|邚:ru|挼:rua|堧:ruan|婑:rui|瞤:run|捼:ruo|' +
  '仨:sa|毢:sai|三:san|桒:sang|掻:sao|閪:se|森:sen|僧:seng|杀:sha|筛:shai|山:shan|伤:shang|弰:shao|奢:she|谁:shei|申:shen|升:sheng|尸:shi|収:shou|书:shu|刷:shua|衰:shuai|闩:shuan|双:shuang|脽:shui|吮:shun|说:shuo|厶:si|忪:song|凁:sou|苏:su|狻:suan|夊:sui|孙:sun|唆:suo|' +
  '他:ta|囼:tai|坍:tan|汤:tang|夲:tao|忑:te|熥:teng|剔:ti|天:tian|旫:tiao|帖:tie|厅:ting|囲:tong|偷:tou|凸:tu|湍:tuan|推:tui|吞:tun|乇:tuo|' +
  '屲:wa|歪:wai|弯:wan|尢:wang|危:wei|昷:wen|翁:weng|挝:wo|乌:wu|' +
  '夕:xi|呷:xia|仙:xian|乡:xiang|灱:xiao|些:xie|心:xin|星:xing|凶:xiong|休:xiu|吁:xu|吅:xuan|削:xue|坃:xun|' +
  '丫:ya|恹:yan|央:yang|幺:yao|倻:ye|一:yi|囙:yin|应:ying|哟:yo|佣:yong|优:you|込:yu|囦:yuan|曰:yue|晕:yun|' +
  '帀:za|災:zai|兂:zan|匨:zang|傮:zao|则:ze|贼:zei|怎:zen|増:zeng|扎:zha|夈:zhai|枬:zhan|张:zhang|佋:zhao|蜇:zhe|贞:zhen|凧:zheng|之:zhi|中:zhong|州:zhou|朱:zhu|抓:zhua|跩:zhuai|专:zhuan|妆:zhuang|隹:zhui|宒:zhun|拙:zhuo|乲:zi|宗:zong|邹:zou|租:zu|钻:zuan|厜:zui|尊:zun|嘬:zuo';

let collator = null;
try {
  collator = new Intl.Collator('zh-CN-u-co-pinyin');
} catch {
  collator = new Intl.Collator('zh');
}

const ANCHORS = PINYIN_ANCHOR_RAW.split('|').map(pair => {
  const [ch, py] = pair.split(':');
  return { ch, py };
});

const charPinyinCache = new Map();

// 崩坏学园2装备名高频多音字补充读音（弥补 ICU 单字默认排序读音与实际词组读音差异）
const POLYPHONE_EXTRAS = {
  长: ['chang'],
  乐: ['yue'],
  调: ['tiao'],
  重: ['chong'],
  藏: ['zang'],
  宿: ['xiu'],
  刹: ['cha'],
  行: ['hang'],
  弹: ['tan'],
  传: ['zhuan'],
  茜: ['xi'],
  伽: ['ga', 'qie'],
  恶: ['wu'],
  单: ['shan', 'chan'],
  率: ['shuai', 'lv'],
  壳: ['qiao'],
  匙: ['chi'],
  解: ['xie'],
  角: ['jue'],
  折: ['she'],
  参: ['shen', 'cen'],
  曾: ['zeng'],
  薄: ['bo'],
  秘: ['bi'],
  阿: ['e'],
  叶: ['xie'],
  乾: ['gan'],
  血: ['xie'],
  露: ['lou'],
  觉: ['jiao'],
};

function isHanCodePoint(cp) {
  return cp >= 0x4e00 && cp <= 0x9fa5;
}

/**
 * 单字转无声调拼音（非汉字返回原小写字符）
 */
export function charToPinyin(ch) {
  if (!ch) return '';
  const hit = charPinyinCache.get(ch);
  if (hit !== undefined) return hit;

  const cp = ch.codePointAt(0);
  if (cp < 0x4e00 || cp > 0x9fa5) {
    const low = ch.toLowerCase();
    charPinyinCache.set(ch, low);
    return low;
  }

  let lo = 0;
  let hi = ANCHORS.length - 1;
  let ans = '';
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (collator.compare(ch, ANCHORS[mid].ch) >= 0) {
      ans = ANCHORS[mid].py;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  charPinyinCache.set(ch, ans || ch);
  return ans || ch;
}

/**
 * 模糊音归一化（兼容平翘舌 zh/z ch/c sh/s、前后鼻音 in/ing en/eng an/ang、鼻边音 n/l）
 */
export function toFuzzySyllable(py) {
  if (!py || py.length <= 1) return py;
  let s = py;
  if (s.startsWith('zh')) s = 'z' + s.slice(2);
  else if (s.startsWith('ch')) s = 'c' + s.slice(2);
  else if (s.startsWith('sh')) s = 's' + s.slice(2);
  else if (s.startsWith('l')) s = 'n' + s.slice(1);

  if (s.endsWith('ing')) s = s.slice(0, -3) + 'in';
  else if (s.endsWith('eng')) s = s.slice(0, -3) + 'en';
  else if (s.endsWith('ang')) s = s.slice(0, -3) + 'an';
  return s;
}

/**
 * 去除「的」「之」「·」与符号连接符后的紧凑文本，用于处理「莱茵清算」→「莱茵的清算」类漏虚词输入
 */
export function stripConnectors(str) {
  return normalizeEquipName(str).replace(/[·•・\-_的之\s()（）]/g, '');
}

/**
 * 判断 queryChars 是否按顺序出现在 targetChars 中（跳字子序列，如「空想水瓶」→「空想星灵·水瓶」）
 */
export function isOrderedSubsequence(queryStr, targetStr) {
  const q = [...queryStr];
  const t = [...targetStr];
  if (q.length < 2 || q.length > t.length) return false;
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

export function buildCharTokens(str) {
  const clean = normalizeEquipName(str).replace(/[·•・\-_\s()（）]/g, '');
  return [...clean].map(ch => {
    const cp = ch.codePointAt(0);
    const isHan = isHanCodePoint(cp);
    const py = charToPinyin(ch);
    const extras = isHan && POLYPHONE_EXTRAS[ch] ? POLYPHONE_EXTRAS[ch] : [];
    const pys = extras.length > 0 ? [py, ...extras] : [py];
    const fpys = [...new Set(pys.map(toFuzzySyllable))];
    return {
      ch,
      isHan,
      py,
      fpy: toFuzzySyllable(py),
      pys,
      fpys,
    };
  });
}

function hasOverlap(arrA, arrB) {
  for (let i = 0; i < arrA.length; i++) {
    for (let j = 0; j < arrB.length; j++) {
      if (arrA[i] && arrA[i] === arrB[j]) return true;
    }
  }
  return false;
}

function charReplaceCost(a, b) {
  if (a.ch === b.ch) return 0;
  // 汉字同音字（包括单字母韵母音节 e/a/o，如 蛾/娥/鹅、阿/啊，以及常见多音字）
  if (a.isHan && b.isHan) {
    if (hasOverlap(a.pys, b.pys)) return 0.22;
    if (hasOverlap(a.fpys, b.fpys)) return 0.38;
  }
  return 1.0;
}

function tokenDeleteCost(tok) {
  return tok.ch === '的' || tok.ch === '之' ? 0.18 : 0.85;
}

function weightedEditDistance(qTokens, winTokens) {
  const m = qTokens.length;
  const n = winTokens.length;
  const dp = new Array(n + 1);
  dp[0] = 0;
  for (let j = 1; j <= n; j++) dp[j] = dp[j - 1] + tokenDeleteCost(winTokens[j - 1]);

  for (let i = 1; i <= m; i++) {
    let prevDiag = dp[0];
    dp[0] += 0.85;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const sub = prevDiag + charReplaceCost(qTokens[i - 1], winTokens[j - 1]);
      const del = dp[j] + 0.85; // query 多打了字
      const ins = dp[j - 1] + tokenDeleteCost(winTokens[j - 1]); // query 漏打了目标里的字（对「的/之」放宽惩罚）
      dp[j] = Math.min(sub, del, ins);
      prevDiag = temp;
    }
  }
  return dp[n];
}

/**
 * 计算查询词与目标装备名的最高局部窗口相似度（0 ~ 1），兼顾同音字、模糊音、错别字与漏字/多字
 */
export function computeFuzzySimilarity(qTokens, targetTokens) {
  const qLen = qTokens.length;
  const tLen = targetTokens.length;
  if (qLen === 0 || tLen === 0) return 0;

  // 若是纯英文拼音输入（>= 4 个字母），额外支持跟目标全拼字符串比对
  const isPureLatin = qLen >= 4 && qTokens.every(t => /^[a-z]$/.test(t.ch));
  if (isPureLatin) {
    const qLatin = qTokens.map(t => t.ch).join('');
    const tPinyin = targetTokens.map(t => t.py).join('');
    if (tPinyin.includes(qLatin)) {
      return 0.88 + Math.min(0.1, (qLatin.length / Math.max(tPinyin.length, 1)) * 0.1);
    }
  }

  if (qLen === 1) return 0;

  // 2 字短词防误报：要求至少有 1 个原字或同音/模糊音汉字锚点（支持单韵母音节 e/a/o，如「月娥」→「月蛾蜕魂」）
  if (qLen === 2) {
    const hasPhoneticAnchor = qTokens.some(qt =>
      targetTokens.some(tt => tt.ch === qt.ch || (qt.isHan && tt.isHan && hasOverlap(qt.fpys, tt.fpys))),
    );
    if (!hasPhoneticAnchor) return 0;
  }

  let bestSim = 0;
  const minWin = Math.max(1, qLen - 1);
  const maxWin = Math.min(tLen, qLen + 1);

  for (let wLen = minWin; wLen <= maxWin; wLen++) {
    for (let start = 0; start <= tLen - wLen; start++) {
      const win = targetTokens.slice(start, start + wLen);
      const dist = weightedEditDistance(qTokens, win);
      const denom = Math.max(qLen, wLen);
      let sim = 1 - dist / denom;
      // 词长完全一致或前缀对齐给予微弱优先加分
      if (start === 0) sim += 0.015;
      if (tLen === qLen && wLen === qLen) sim += 0.025;
      if (sim > bestSim) bestSim = sim;
    }
  }

  return Math.min(1, bestSim);
}
