// 静态图鉴规则。技能突破使用满级描述里的 X(Y) 在 0–10 破间线性插值。
function interpolate(start, end, level) {
  const k = Number.isFinite(level) ? Math.max(0, Math.min(10, level)) : 10;
  return (start * (10 - k) + end * k) / 10;
}

const stats = new Map([
  ['全伤害', 'all'], ['角色全伤害', 'all'],
  ['武器攻击力', 'atk'], ['全武器攻击力', 'atk'],
  ['暴击率', 'critRate'], ['暴击伤害', 'critDmg'], ['攻速', 'speed'],
  ['载弹量', 'ammo'], ['载弹量上限', 'ammo'], ['全武器载弹量上限', 'ammo'],
]);
const scopedStats = new Map([
  ['攻击力', 'atk'], ['伤害', 'weaponDamage'], ['造成的伤害', 'weaponDamage'],
  ['造成伤害', 'weaponDamage'], ['暴击率', 'critRate'], ['暴击伤害', 'critDmg'],
  ['攻速', 'speed'], ['载弹量', 'ammo'], ['载弹量上限', 'ammo'],
]);
const weaponTypes = new Set([
  '手枪', '手枪-手炮', '手枪-速射', '霰弹', '霰弹-独头', '霰弹-多头', '近战', '近战-刀剑',
  '近战-电锯', '狙击', '狙击枪', '自动步枪', '单兵火箭', '特殊', '特殊-弓', '喷雾', '投掷',
  '放置', '放置-炮台', '放置-人形', '放置-地雷', '放置-特殊', '放置-诱导', '放置-远古兵器',
]);

function statTarget(term, weapon, self, held) {
  if (stats.has(term)) return { key: stats.get(term), active: true };
  const [scope, name, extra] = term.split(/武器的?/);
  if (extra !== undefined || !scopedStats.has(name)) return null;
  const key = scopedStats.get(name);
  if (scope === '该') return { key, active: self };
  if (['当前', '手持', '当前手持'].includes(scope)) return { key, active: held };
  if (!scope.endsWith('类')) return null;
  const types = scope.slice(0, -1).split('、').map(type => type.replace(/类$/, ''));
  if (!types.every(type => weaponTypes.has(type))) return null;
  const base = weapon.baseType || '';
  const active = types.some(type => base === type || base.startsWith(type + '-') || (type === '狙击' && base === '狙击枪'));
  return { key, active };
}

// 只接受完整的常驻属性语句。每个子句都必须可解释，避免把条件之后的逗号误判为常驻。
function simpleSkill(skill, level, weapon, self, held) {
  const text = String(skill.maxLvDesc || skill.desc || '').trim().replace(/。$/, '')
    .replace(/(手枪|自动步枪|近战|投掷|放置|霰弹)，(?=自动步枪|狙击|霰弹|放置|单兵火箭|特殊)/g, '$1、');
  if (text.includes('@')) return null;
  const values = [];
  const pattern = text.replace(/(\d+(?:\.\d+)?)(?:\((\d+(?:\.\d+)?)\))?/g, (_, x, y) => {
    values.push(interpolate(Number(x), Number(y ?? x), level));
    return '@';
  });
  const effects = [];
  for (const sentence of pattern.split(/[，；]/)) {
    const front = sentence.match(/^(?:角色)?(提升|增加|提高|减少|降低)(?:角色)?@%的?([\u4e00-\u9fff、-]+)$/);
    const rear = sentence.match(/^([\u4e00-\u9fff、-]+)(提升|增加|提高|减少|降低)@%$/);
    const flat = sentence.match(/^(增加|减少)@点?(该)?武器攻击力$/);
    const verb = front?.[1] || rear?.[2] || flat?.[1];
    if (!verb) return null;
    const value = values.shift() * (['降低', '减少'].includes(verb) ? -1 : 1);
    const term = front?.[2] || rear?.[1];
    if (['移速', '常驻移速', '闪避率', '减伤', '生命值上限', '最大生命值', '使魔攻击力', '受到的伤害'].includes(term)) {
      effects.push({ omitted: term });
      continue;
    }
    const target = flat ? { key: 'flatAtk', active: !flat[2] || self } : statTarget(term, weapon, self, held);
    if (!target || !Number.isFinite(value)) return null;
    // “某类武器伤害提升，攻速提升”等省略主语的后半句无法确定作用范围。
    if (!term?.includes('类武器') && text.includes('类武器')) return null;
    const hasWeapon = weapon.uid != null || Boolean(weapon.baseType);
    effects.push({ key: target.key, value, active: target.active && (hasWeapon || target.key === 'all') });
  }
  return effects;
}

const isSilver = item => [21131, 21132].includes(Number(item?.uid));

/**
 * items 包含原装各槽位，weapon 为结算伤害的武器，二者均用 merged.json 原始记录。
 * context 可传 bronya、backup、heldUid、breaks（UID → 按技能顺序排列的破数，默认 10）、
 * inField（目标是否在领域内，默认是）及 time（从初次入场起算的秒数，默认 0）。
 * 同项加算，flatAtk 为点数，其他为百分数。coverage 逐件列出规则范围，不表示实测精度。
 * 标明“时序另算”的效果没有加入本函数的数值，避免重复结算。
 */
export function modifiers(items, weapon, context = {}) {
  const out = {
    atk: 0, flatAtk: 0, all: 0, weaponDamage: 0, critRate: 0, critDmg: 0,
    speed: 0, ammo: 0, vulnerable: 0, coverage: [],
  };
  weapon = weapon ?? {};
  const { heldUid = weapon.uid, time = 0, inField = true } = context;
  const held = heldUid != null && Number(heldUid) === Number(weapon.uid);
  const rocket = weapon.baseType === '单兵火箭';
  const unique = new Set();
  for (const item of items) {
    if (!item) continue;
    const { uid, title } = item;
    const modeled = [];
    const omitted = [];
    const self = Number(uid) === Number(weapon.uid);
    const levels = context.breaks?.[uid] || [];
    const at = (index, low, high) => interpolate(low, high, levels[index]);
    const duplicate = unique.has(title);
    if (item.desc?.includes('唯一装备')) unique.add(title);

    // 同名的活动装备可能有不同规则，专用规则只匹配已核对的 UID。
    if (duplicate) {
      omitted.push('唯一装备重复携带');
    } else if (isSilver(item)) {
      const six = Number(uid) === 21132;
      const field = six ? at(1, 250, 300) : at(1, 125, 175);
      if (self && context.bronya) out.atk += six ? at(0, 750, 900) : at(0, 375, 525);
      if (rocket) out.atk += field;
      out.all += field;
      if (inField && context.backup?.some(isSilver) && time >= 0 && time < 9.09) {
        out.vulnerable += 300;
      }
      modeled.push('奇迹幻象·布洛妮娅专属攻击，粒子束和爆炸由时序另算', '天使领域·火箭攻击、全伤、原装与备用同时携带的首次入场易伤');
      omitted.push('天使领域·减速和时停');
    } else if ([40104, 40105].includes(Number(uid))) {
      if (held && rocket) out.atk += at(0, 100, 120);
      modeled.push('群星之力·手持火箭攻击', '星座守护·每千点攻击增伤由时序另算');
      omitted.push('群星之力·移速和接触攻击', ...(item.skills || []).slice(2).map(skill => skill.title));
    } else if ([2992, 2993].includes(Number(uid))) {
      const six = Number(uid) === 2993;
      const penalty = at(0, 50, 30);
      if (held) {
        out.atk += six ? 250 : 150;
        out.weaponDamage += six ? 300 : 200;
      } else if (weapon.uid != null) {
        out.weaponDamage -= penalty;
      }
      out.all -= penalty;
      modeled.push('雪地的精灵·当前武器攻击和增伤、全伤降低，非当前武器属性减伤并入武器伤害');
      omitted.push('掌心的温度·切换角色重置冷却');
    } else if ([40286, 40287].includes(Number(uid))) {
      out.all += Number(uid) === 40287 ? at(0, 400, 500) : at(0, 200, 300);
      modeled.push('爱心攻势·全伤，固定伤害由时序另算');
      omitted.push('击败敌人获得能量铭刻', '温柔蛋包饭·能量铭刻附加伤害');
    } else if (Number(uid) === 21112) {
      modeled.push('无法获求之血·切换增益由时序另算');
      omitted.push('极珍贵血液', '献祭、护盾和恢复生命');
    } else if (Number(uid) === 21100) {
      modeled.push('抵达冥府之途·激活增益由时序另算');
      omitted.push('移速', '通往天界之路');
    } else if ([7126, 7127].includes(Number(uid))) {
      modeled.push('时空层级·增益由时序另算');
      omitted.push('时停', '扭曲时间流', '高层级额外随机伤害');
    } else {
      for (const [index, skill] of (item.skills || []).entries()) {
        const label = skill?.title || '技能 ' + (index + 1);
        const passive = skill && (item.type === 'pet' ? skill.type === '固有'
          : (!skill.type || ['固有', '被动'].includes(skill.type))
            && (['passiveSkill', 'costume'].includes(item.type) || (item.type === 'weapon' && self)));
        const effects = passive && simpleSkill(skill, levels[index], weapon, self, held);
        if (!effects || !effects.some(effect => effect.key)) {
          omitted.push(label);
          continue;
        }
        for (const effect of effects) {
          if (effect.omitted) omitted.push(label + '·' + effect.omitted);
          else if (effect.active) out[effect.key] += effect.value;
        }
        modeled.push(label + (effects.some(effect => effect.active) ? '' : '（当前武器不适用）'));
      }
    }
    const status = !modeled.length ? 'base' : omitted.length ? 'partial' : 'modeled';
    out.coverage.push({ uid, title, status, modeled, omitted });
  }
  return out;
}
