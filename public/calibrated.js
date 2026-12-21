// 喷雾套（A03-水瓶-喷雾）校准内核。
// 只处理「阿库莉亚 + 雷鸣萨迦」这套：静态面板、终结技、满溢、希露、Runload、
// 苍之幻想诗、奇妙气息、康娜都已按 2026-11-13 的实测对上。
// 其他主武器/其他角色没有校准，返回 supported=false 或标 warnings。

export const A03_UID = {
  saka: 21040,
  xilu: 20930,
  lightning: 21166,
  gunner: 1539,
  star: 40168,
  luo: 40232,
  fire: 40159,
  pet: 7116,
  whiteCostume: 1097,
};

export const A03_BREAKS = {
  saka: 9,
  cang: 9,
  xilu: 10,
  gunner: 0,
  starGroup: 10,
  starConst: 8,
  starQimiao: 7,
  luoAmmo: 6,
  luoAll: 7,
  fire: 0,
  pet: 0,
};

export const MAX_BREAKS = Object.fromEntries(Object.keys(A03_BREAKS).map(key => [key, 10]));

const K0 = 25.22;              // 阿库莉亚基础 + 苍之幻想诗 442% + 特性等，未拆
const K_CANG_ALL = 442;        // K0 里含的苍之幻想诗全伤（9 破）
const ULT = 2.4103;            // 全域律令，独立乘区
const FLASH = 1.6099;          // 携带闪电杯，来源未知
const AKULIA_AMMO = 54;        // 阿库莉亚基础：喷雾载弹 +54%
const LONG_THINK = 38;         // 长考 γ 26 + 堡垒 12

const TITLES = {
  saka: '雷鸣萨迦',
  xilu: '希露的小小心愿',
  lightning: '闪电杯',
  gunner: '枪弹天使',
  star: '空想星灵·水瓶β',
  luo: '罗生门·夜色无尽',
  fire: '火力风暴',
  pet: '康娜霍德',
};

const n = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (zero, max, k) => zero + (max - zero) * clamp(n(k), 0, 10) / 10;
const isSpray = item => String(item?.baseType || '').startsWith('喷雾');
const hasTitle = (items, title) => items.some(item => item?.title === title);

function breakOf(breaks, key) {
  return clamp(breaks && breaks[key] !== undefined ? n(breaks[key]) : 10, 0, 10);
}
function valueAt(breaks, key, zero, max) {
  return lerp(zero, max, breakOf(breaks, key));
}
function traitPct(traitDefs, traits, name) {
  const def = (traitDefs || []).find(entry => entry.name === name);
  if (!def || !Array.isArray(def.props)) return 0;
  const layer = clamp(Math.round(n(traits?.[name])), 0, def.props.length);
  return layer ? n(def.props[layer - 1]) * 100 : 0;
}

function parseWeaponSkill(item) {
  const text = String(item?.maxLvDesc || item?.desc || '');
  const hitMatch = text.match(/释放\s*(\d+)\s*次攻击/);
  const dmgMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?\s*%武器攻击力/);
  const zero = dmgMatch ? n(dmgMatch[1]) : 0;
  const max = dmgMatch && dmgMatch[2] ? n(dmgMatch[2]) : zero;
  return {
    zero,
    max,
    hits: hitMatch ? Math.max(1, Number(hitMatch[1])) : Math.max(1, Math.round(n(item?.multiShootLineNum) || 1)),
  };
}

// 只认一般性的「喷雾伤害/全伤害/载弹/攻击/暴击/攻速」；条件叠层类一律标未校准。
function genericSupport(item) {
  const text = String(item?.maxLvDesc || item?.desc || '');
  if (!text) return null;
  const out = {
    sprayDmg: 0, allDmg: 0, ammo: 0, atkPct: 0, flatAtk: 0,
    critRate: 0, critDmg: 0, speed: 0, conditional: false,
  };
  const pair = re => {
    const match = text.match(re);
    if (!match) return 0;
    const base = n(match[1]);
    const max = match[2] !== undefined ? n(match[2]) : base;
    return Math.max(base, max);
  };
  out.sprayDmg = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?喷雾类武器造成的伤害/)
    || pair(/喷雾类武器造成的伤害提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%/);
  out.allDmg = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?全伤害/)
    || pair(/全伤害提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%/);
  out.ammo = pair(/增加\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?载弹/)
    || pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?弹药上限/);
  out.atkPct = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?武器攻击力/);
  out.flatAtk = pair(/增加\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?点攻击力/);
  out.critRate = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?暴击率/);
  out.critDmg = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?暴击伤害/);
  out.speed = pair(/提升\s*(\d+(?:\.\d+)?)\s*(?:\((\d+(?:\.\d+)?)\))?%[^，。；]*?攻速/);
  out.conditional = /攻击后|使用后|命中后|每消耗|每有|叠加|层|持续|冷却|切换|击败/.test(text);
  if (!out.sprayDmg && !out.allDmg && !out.ammo && !out.atkPct && !out.flatAtk && !out.critRate && !out.critDmg && !out.speed) {
    return null;
  }
  return out;
}

function emptyResult(reason) {
  return { supported: false, reason, warnings: [reason] };
}

/**
 * @param {object} build
 *   weapons: 主武器 item[]；badges: 主徽章 item[]；costume/backupCostume/pet: item
 *   granted: {active, passives}
 *   traits/traitDefs：特性层数
 *   breaks: 技能破数；缺省 10（优化器默认满破）
 *   enhance: 武器追加等级，缺省 99
 *   buffs: {xiluUsed, manyi, runloadStacks, ult, petBuff, petUlt, attackFace, speedFace, cangOnHit, qimiaoStacks}
 */
export function calcWithBuffs(build, buffs = {}) {
  const weapons = (build.weapons || []).filter(Boolean);
  const badges = (build.badges || []).filter(Boolean);
  const costume = build.costume || null;
  const backupCostume = build.backupCostume || null;
  const pet = build.pet || null;
  const all = [...weapons, ...badges, costume, backupCostume, pet].filter(Boolean);
  const breaks = build.breaks || {};
  const enhance = build.enhance === undefined ? 99 : n(build.enhance);
  const granted = build.granted || {};
  const passives = granted.passives || [];
  const warnings = [];

  if (!weapons.length || !weapons.every(isSpray)) {
    return emptyResult('这个内核只支持三把喷雾武器的配装');
  }
  if (build.characterId && build.characterId !== 'akulia') {
    return emptyResult('目前只校准了阿库莉亚');
  }
  const sakaItem = weapons.find(item => item.title === TITLES.saka);
  if (!sakaItem) return emptyResult('主武器需要雷鸣萨迦');
  const star = badges.find(item => item.title === TITLES.star);
  const hasStar = Boolean(star);
  const hasXilu = hasTitle(weapons, TITLES.xilu);
  const hasLightning = hasTitle(weapons, TITLES.lightning);
  const hasLuo = hasTitle(badges, TITLES.luo);
  const hasFire = hasTitle(badges, TITLES.fire);
  const petKona = pet?.title === TITLES.pet;
  const gunnerCount = [costume, backupCostume].filter(item => item?.title === TITLES.gunner).length;
  const sprayCount = weapons.length;
  const hasBottle = passives.includes('瓶间共鸣');
  const hasVitality = passives.includes('活力链接');
  const hasManyiActive = granted.active === '满溢之瓶';
  if (hasManyiActive && buffs.manyi) warnings.push('满溢之瓶：+200% 喷雾伤害，按独立乘区');

  // 非 A03 校准件的通用支持：只认一般性的伤害/载弹/攻击/暴击/攻速，条件类按常驻近似
  const KNOWN = new Set(Object.values(TITLES));
  const genericFactors = [];
  const genericSpeedFactors = [];
  let genericAmmo = 0;
  let genericAtkPct = 0;
  let genericFlatAtk = 0;
  let genericCritRate = 0;
  let genericCritDmg = 0;
  for (const item of [...badges, costume, backupCostume, pet]) {
    if (!item || KNOWN.has(item.title)) continue;
    const text = String(item.maxLvDesc || item.desc || '');
    if (text.includes('空想神话系列武器') && !weapons.some(weapon => weapon.seriesText === '空想神话')) continue;
    if (/(?:近战类武器|近战武器)/.test(text) && !weapons.some(weapon => String(weapon.baseType || '').startsWith('近战'))) continue;
    if (/单兵火箭类武器/.test(text) && !weapons.some(weapon => String(weapon.baseType || '') === '单兵火箭')) continue;
    if (/放置-炮台类武器/.test(text) && !weapons.some(weapon => String(weapon.baseType || '') === '放置-炮台')) continue;
    if (/自动步枪类武器/.test(text) && !weapons.some(weapon => String(weapon.baseType || '').includes('自动步枪'))) continue;
    const generic = genericSupport(item);
    if (!generic) continue;
    if (generic.sprayDmg) genericFactors.push(1 + generic.sprayDmg / 100);
    if (generic.allDmg) genericFactors.push(1 + generic.allDmg / 100);
    genericAmmo += generic.ammo;
    genericAtkPct += generic.atkPct;
    genericFlatAtk += generic.flatAtk;
    genericCritRate += generic.critRate;
    genericCritDmg += generic.critDmg;
    if (generic.speed) genericSpeedFactors.push(1 + generic.speed / 100);
    if (generic.conditional) warnings.push(`${item.title}：条件/叠层效果按常驻近似`);
  }

  const sakaSkill = parseWeaponSkill(sakaItem);
  const sakaMult = valueAt(breaks, 'saka', sakaSkill.zero || 630, sakaSkill.max || 900);
  const cangAll = valueAt(breaks, 'cang', 370, 450);
  const cangOnHit = valueAt(breaks, 'cang', 310, 400);
  const xiluAll = valueAt(breaks, 'xilu', 800, 1000);
  const gunnerAmmo = valueAt(breaks, 'gunner', 80, 100);
  const gunnerDmg = valueAt(breaks, 'gunner', 10, 12);
  const gunnerAtk = valueAt(breaks, 'gunner', 450, 600);
  const starGroupAmmo = valueAt(breaks, 'starGroup', 80, 100);
  const starGroupDmg = valueAt(breaks, 'starGroup', 200, 250);
  const starConst = valueAt(breaks, 'starConst', 12, 15);
  const luoAllPer = valueAt(breaks, 'luoAll', 65, 90);
  const luoAllSpeed = valueAt(breaks, 'luoAll', 40, 55);
  const luoPerAmmo = valueAt(breaks, 'luoAmmo', 1.1, 1.4);
  const fireAmmo = valueAt(breaks, 'fire', 100, 120);
  const fireAtkPer = valueAt(breaks, 'fire', 1.6, 2);
  const runloadPer = valueAt(breaks, 'fire', 20, 25);
  const qimiaoPer = valueAt(breaks, 'starQimiao', 20, 25);
  const petCrit = valueAt(breaks, 'pet', 30, 60);
  const petCritDmg = valueAt(breaks, 'pet', 50, 100);
  const petUltSpeed = valueAt(breaks, 'pet', 50, 100);

  const critRateTrait = traitPct(build.traitDefs, build.traits, '暴怒');
  const critDmgTrait = traitPct(build.traitDefs, build.traits, '爆裂');
  const speedTrait = traitPct(build.traitDefs, build.traits, '迅手');
  const thunderTrait = traitPct(build.traitDefs, build.traits, '怒雷');

  // 载弹：Σ载弹% 不含希露动态；希露动态 ×1.2 单独乘
  let pctBase = AKULIA_AMMO + gunnerAmmo * gunnerCount + genericAmmo;
  if (star) pctBase += starGroupAmmo;
  if (hasLuo) pctBase += 50 * sprayCount;
  if (hasFire) pctBase += fireAmmo;
  let pct = pctBase + LONG_THINK + (buffs.ult ? 12 : 0);
  const xiluMul = buffs.xiluUsed && hasXilu ? 1.2 : 1;
  const baseAmmo = n(sakaItem.ammoMaxLv) || 21;
  const screenAmmo = Math.floor(baseAmmo * (1 + pct / 100) * xiluMul);
  const extra = (screenAmmo / baseAmmo - 1) * 100;
  const totalAmmo = [...weapons, ...(build.backupWeapons || []).filter(Boolean)]
    .filter(isSpray)
    .reduce((sum, item) => sum + Math.floor((n(item.ammoMaxLv) || 0) * (1 + pct / 100) * xiluMul), 0);

  // 攻击
  const panAtk = Math.floor((n(sakaItem.damageMaxLv) || 0) * (1 + 0.10 + 0.002 * enhance));
  const flatAtk = (hasBottle ? 100 * sprayCount : 0) + genericFlatAtk;
  const gunnerAtkTotal = totalAmmo > 100 ? gunnerAtk * gunnerCount : 0;
  const fireAtk = hasFire ? (0.48 * (fireAtkPer / 1.6) * pctBase + 119.3 * (fireAtkPer / 1.6)) : 0;
  const attackBeforeFace = Math.floor((panAtk + flatAtk + gunnerAtkTotal + fireAtk) * (1 + genericAtkPct / 100));
  const attackFace = buffs.attackFace && sprayCount >= 2 ? 1.12 : 1;
  const attack = Math.floor(attackBeforeFace * attackFace);

  // 伤害提升：K 里的苍之幻想诗全伤按破数修正；元素池按 54% + 怒雷
  const elementFactor = (1.54 + thunderTrait / 100) / 1.64;
  const K = K0 * (1 + cangAll / 100) / (1 + K_CANG_ALL / 100) * elementFactor;
  const energy = 1 + gunnerCount * (gunnerDmg / 100) * (extra / 100);
  const types = new Set(weapons.map(item => String(item.baseType || '')));
  const allTypesDifferent = hasLuo && sprayCount >= 2 && types.size >= sprayCount;
  if (allTypesDifferent) warnings.push('诸恶相成 400%：按三把喷雾类型全不同触发，未实测');
  const zhuE = hasLuo ? (1 + luoAllPer * sprayCount / 100) * (allTypesDifferent ? 5 : 1) : 1;
  const luo = hasLuo ? 1 + luoPerAmmo * screenAmmo / 100 : 1;
  const group = hasStar ? 1 + starGroupDmg / 100 : 1;
  const constellation = hasStar ? Math.pow(1 + starConst / 100, Math.min(68, Math.floor(extra / 25))) : 1;
  const over200 = hasStar && screenAmmo > 200 ? 16 : 1;
  const flash = hasLightning ? FLASH : 1;
  const manyi = buffs.manyi && hasManyiActive ? 3 : 1;
  const manyiExtra = buffs.manyi && hasManyiActive && totalAmmo > 1500 ? 3 : 1;
  if (manyiExtra > 1) warnings.push('满溢之瓶额外 +200% 全伤：总载弹 >1500（未实测）');
  const xilu = buffs.xiluUsed && hasXilu ? 1 + xiluAll / 100 : 1;
  const runload = buffs.runloadStacks && hasFire
    ? 1 + runloadPer * clamp(n(buffs.runloadStacks), 0, 10) / 100
    : 1;
  const ult = buffs.ult ? ULT : 1;
  const genericDmg = genericFactors.reduce((product, value) => product * value, 1);
  const dmgBoost = K * energy * zhuE * luo * group * constellation * over200 * flash * manyi * manyiExtra * xilu * runload * ult * genericDmg;

  // 暴击 / 暴伤
  const petBuff = Boolean(buffs.petBuff && petKona);
  const critRate = (n(sakaItem.criticalRate) || 0) * 100 + critRateTrait + (petBuff ? petCrit : 0) + genericCritRate;
  const critDmgPanel = 200 + critDmgTrait + (petBuff ? petCritDmg : 0) + genericCritDmg;
  const critMult = critDmgPanel / 100;
  const expectedCrit = 1 + clamp(critRate, 0, 100) / 100 * (critMult - 1);

  // 命中乘区：苍之幻想诗 + 奇妙气息，不进面板
  const cang = buffs.cangOnHit && sprayCount > 1 ? 1 + cangOnHit / 100 : 1;
  const qimiaoStacks = clamp(n(buffs.qimiaoStacks), 0, 10);
  const qimiao = qimiaoStacks ? 1 + qimiaoPer * qimiaoStacks / 100 : 1;
  const skillMult = sakaMult / 100;
  const single = attack * skillMult * dmgBoost * critMult * cang * qimiao;
  const expectedSingle = attack * skillMult * dmgBoost * expectedCrit * cang * qimiao;

  // 攻速：每个来源单独相乘；A03 的 32.8 是闪电杯持握时的峰值
  const luoSpeed = hasLuo ? 1 + luoAllSpeed * sprayCount / 100 : 1;
  const vitality = hasVitality ? 1.3 : 1;
  const speedFace = buffs.speedFace && sprayCount >= 1 ? 1.12 : 1;
  const petSpeed = buffs.petUlt && petKona ? 1 + petUltSpeed / 100 : 1;
  const genericSpeed = genericSpeedFactors.reduce((product, value) => product * value, 1);
  const speed = (n(sakaItem.fireRateMaxLv) || 2.4) * (1 + speedTrait / 100) * vitality * luoSpeed * speedFace * petSpeed * genericSpeed;
  const hitsPerUse = Math.max(1, sakaSkill.hits);
  const dps = expectedSingle * speed * hitsPerUse;

  // 其他主武器自身伤害未建模：它们的攻击力/技能倍率不在本次校准范围
  const otherAttackWeapons = weapons.filter(item => item !== sakaItem && n(item.damageMaxLv) > 0);
  if (otherAttackWeapons.length) warnings.push('其他喷雾武器的自身伤害未建模，只计入它们提供的增益');
  if (buffs.cangOnHit) warnings.push('苍之幻想诗按命中生效，不显示在面板');
  if (qimiaoStacks) warnings.push('奇妙气息按命中生效，不显示在面板');

  return {
    supported: true,
    reason: '',
    items: {
      saka: sakaItem.title,
      xilu: hasXilu,
      lightning: hasLightning,
      star: Boolean(star),
      luo: hasLuo,
      fire: hasFire,
      pet: pet?.title || '',
      gunners: gunnerCount,
      sprays: sprayCount,
    },
    breaks: {
      saka: breakOf(breaks, 'saka'),
      cang: breakOf(breaks, 'cang'),
      xilu: breakOf(breaks, 'xilu'),
      gunner: breakOf(breaks, 'gunner'),
      starGroup: breakOf(breaks, 'starGroup'),
      starConst: breakOf(breaks, 'starConst'),
      starQimiao: breakOf(breaks, 'starQimiao'),
      luoAmmo: breakOf(breaks, 'luoAmmo'),
      luoAll: breakOf(breaks, 'luoAll'),
      fire: breakOf(breaks, 'fire'),
      pet: breakOf(breaks, 'pet'),
    },
    ammo: { pctBase, pct, screen: screenAmmo, extra, total: totalAmmo },
    attack: { panel: panAtk, flat: flatAtk, gunner: gunnerAtkTotal, fire: fireAtk, beforeFace: attackBeforeFace, face: attackFace, total: attack },
    damage: { K, energy, zhuE, luo, group, constellation, over200, flash, manyi, manyiExtra, xilu, runload, ult, boost: dmgBoost, panel: (dmgBoost - 1) * 100 },
    crit: { rate: critRate, dmgPanel: critDmgPanel, mult: critMult, expectedMult: expectedCrit },
    hit: { skillMult: sakaMult, hitsPerUse, cang, qimiao: qimiaoStacks ? qimiao : 1, qimiaoStacks },
    single,
    expectedSingle,
    speed,
    dps,
    totalDps: dps,
    warnings,
  };
}

export function stableFlags() {
  return {
    xiluUsed: false, manyi: false, runloadStacks: 0, ult: false,
    petBuff: false, petUlt: false, attackFace: false, speedFace: false,
    cangOnHit: false, qimiaoStacks: 0,
  };
}

export function burstFlags(build) {
  const weapons = (build.weapons || []).filter(Boolean);
  const badges = (build.badges || []).filter(Boolean);
  const granted = build.granted || {};
  const sprayCount = weapons.length;
  const hasXilu = hasTitle(weapons, TITLES.xilu);
  const hasLightning = hasTitle(weapons, TITLES.lightning);
  const hasFire = hasTitle(badges, TITLES.fire);
  const hasStar = hasTitle(badges, TITLES.star);
  const petKona = build.pet?.title === TITLES.pet;
  return {
    xiluUsed: hasXilu,
    manyi: granted.active === '满溢之瓶',
    runloadStacks: hasFire ? 10 : 0,
    ult: true,
    petBuff: petKona,
    petUlt: petKona,
    attackFace: sprayCount >= 2,
    speedFace: sprayCount >= 1,
    cangOnHit: sprayCount >= 2,
    qimiaoStacks: hasStar ? 10 : 0,
  };
}

export function calcSprayBuild(build) {
  const stable = calcWithBuffs(build, stableFlags());
  const burst = calcWithBuffs(build, burstFlags(build));
  return { ...stable, stable, burst };
}
