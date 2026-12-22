import {modifiers} from './modifiers.js';

const ticks = seconds => Math.round(seconds*100);
const factor = percent => Math.max(0,1+percent/100);
const rocket = item => item?.baseType?.startsWith('单兵火箭');
const silver = item => [21131,21132].includes(item?.uid);
const petIds = [7126,7127];

// An isolated, deterministic, single-target comparison. Time is discretized at
// 10 ms; attack cadence carries the fractional cycle into the next tick.
export function runTraining({config:c,items,weapons,badges,pet,backup}) {
  const warnings = new Set();
  const assumptions = [
    '单目标、全程命中、无减伤、暴击取期望，图鉴满级面板，不含 +99。未指定的技能按满突破。',
    '同类加成相加，不同类别相乘。按战斗时间结算，动作时间由输入指定。未检查负重、解锁和全局冷却合法性。',
  ];
  if (c.bronya) assumptions.push('二代布洛妮娅按 50 级，计入火箭类基础攻击、全伤、属性伤害。未计精通分支、限解和三位一体。');
  if (weapons.some(silver)) assumptions.push('银之幻象按每束首次命中爆炸一次，每 0.1 秒持续命中，共 6 秒，持续伤害按结算时属性计算。');
  if (items.some(i=>i.uid===21112)) assumptions.push('Rh-null 切换按满生命献祭。未模拟回血、回弹和自动切换。');
  if (items.some(i=>i.uid===21100)) assumptions.push('通道每 0.05 秒消耗 1 枚弹药，持有对应武器满整秒叠层，未计取消后的回弹和减冷却。');
  if (petIds.includes(pet?.uid)) assumptions.push('午夜狂欢按连续三次使魔技能后进入全部增益时段近似，不推断前两次随机档位。');
  if (backup.length) assumptions.push('备用栏只用于判断银之幻象的双持条件。');
  const bySource = Object.create(null);
  const trace = [];
  const history = [];
  const length=ticks(c.seconds);
  const queue=new Map();
  const cache=new Map();
  let shots=0, hits=0, peak=0, total=0, elapsed=0;
  let held=weapons.findIndex(Boolean), firingTo=0, nextShot=0;
  let rabbitUntil=0, boostUntil=0, petUntil=0, petUses=0, activated=-1, heldTicks=0, rhUntil=0;
  const taurus=badges.find(i=>[40104,40105].includes(i?.uid));
  const fixed=badges.find(i=>[40286,40287].includes(i?.uid));
  const rh=weapons.find(i=>i?.uid===21112);
  const passage=weapons.find(i=>i?.uid===21100);
  const scale=(item,index,base,max) => base+(max-base)*(c.breaks[item.uid]?.[index]??10)/10;
  const first=weapons.find(Boolean);
  function stats(item) {
    const heldUid=weapons[held]?.uid;
    const key=[item?.uid,heldUid,elapsed>=909].join('/');
    if (!cache.has(key)) {
      const context={bronya:c.bronya,heldUid,inField:c.inField,backup,time:elapsed/100,breaks:c.breaks};
      cache.set(key,modifiers(items,item || {},context));
    }
    return cache.get(key);
  }
  const coverage=stats(first).coverage;
  for (const row of coverage) {
    if (row.omitted.length) warnings.add(row.title+' 未计入或仅部分计入：'+row.omitted.join('、'));
  }
  const maxAmmo=weapons.map(w=>w ? Math.max(0,Math.round((w.ammoMaxLv||0)*factor(stats(w).ammo))) : 0);
  const ammo=[...maxAmmo];
  function consume(slot) {
    if (c.unlimitedAmmo || !maxAmmo[slot]) return true;
    if (ammo[slot]<1) return false;
    --ammo[slot];
    return true;
  }
  function record(event) {
    if (c.trace) trace.push({at:elapsed/100,...event});
  }
  function impact(source,value,count=1) {
    if (!Number.isFinite(value) || value<0) throw new Error('无效的伤害数值：'+source);
    if (!value) return;
    bySource[source]=(bySource[source]||0)+value*count;
    peak=Math.max(peak,value);
    total+=value*count;
    hits+=count;
  }
  function panel(w) {
    const mod=stats(w);
    const isRocket=rocket(w);
    const enhanced=c.bronya && isRocket;
    const boosted=elapsed<boostUntil;
    let {atk,all,speed,critRate,weaponDamage}=mod;
    if (enhanced) { atk+=150; all+=180; } // public/data/gen2.json: 10×15%, 9×20%, 9×4%.
    if (elapsed<rhUntil) {
      all+=scale(rh,1,600,800);
      speed+=2*scale(rh,1,70,90);
    }
    if (activated>=0) {
      atk+=scale(passage,0,800,950);
      all+=Math.min(5,Math.floor(heldTicks/100))*scale(passage,0,16,20);
    }
    if (elapsed<petUntil) {
      const penalty=pet.uid===7127?10:20;
      speed+=scale(pet,3,40,80)-penalty;
      all+=scale(pet,3,60,120)-penalty;
      critRate+=pet.uid===7127?scale(pet,3,45,90):scale(pet,3,40,80);
    }
    const attack=((w.damageMaxLv||0)+mod.flatAtk)*factor(atk)*(boosted&&isRocket?3:1);
    const rate=(w.fireRateMaxLv||0)*factor(speed)*(boosted?1.6:1);
    if (isRocket && taurus) weaponDamage+=Math.min(1000,Math.floor(attack/1000))*scale(taurus,1,2,2.4);
    const crit=Math.max(0,Math.min(1,(w.criticalRate||0)+critRate/100));
    const expected=attack*factor(all)*factor(weaponDamage)*factor(mod.vulnerable)
      *(enhanced && !['none','physic'].includes(w.damageType)?1.36:1)
      *(1+crit*(1+mod.critDmg/100));
    return {attack,rate,expected};
  }
  function fire(w) {
    const {rate,attack,expected}=panel(w);
    if (rate<=0 || !w.damageMaxLv) {
      warnings.add(w.title+' 没有可直接计算的普通攻击，跳过本段');
      firingTo=0;
      return;
    }
    if (!consume(held)) { firingTo=0; warnings.add(w.title+' 弹药已耗尽'); return; }
    shots++;
    record({op:'shot',uid:w.uid,slot:held,attack,rate,ammo:ammo[held]});
    nextShot=Math.max(elapsed-1,nextShot)+100/rate;
    if (!silver(w)) {
      impact(w.title,expected,Math.max(1, Math.round(w.multiShootLineNum||1)));
      if (w.skills?.length) warnings.add(w.title+' 的直接攻击按图鉴基础倍率与弹片数估算');
      return;
    }
    const beams=c.bronya ? 2 : 1;
    if (c.bronya) impact(w.title+'·爆炸',expected*1018,beams);
    for (let t=elapsed+10;t<=elapsed+600 && t<length;t+=10) {
      if (!queue.has(t)) queue.set(t, new Map());
      const group=queue.get(t);
      group.set(w,(group.get(w)||0)+beams);
    }
  }
  function action(a) {
    const w=weapons[a.slot];
    if (['use','fire'].includes(a.op) && !w) {
      warnings.add('武器槽 '+a.slot+' 为空，对应动作跳过');
      return;
    }
    record(a);
    switch (a.op) {
      case 'use':
        if (![21112,21100].includes(w.uid)) { warnings.add('未实现 '+w.title+' 的主动使用效果'); break; }
        held=a.slot; firingTo=0;
        if (w.uid===21112) {
          if (elapsed<rhUntil) rhUntil=0;
          else if (consume(held)) rhUntil=elapsed+2500;
          else warnings.add('Rh-null 弹药已耗尽');
        } else {
          heldTicks=0;
          activated=activated>=0 ? -1 : elapsed;
        }
        break;
      case 'fire':
        held=a.slot;
        firingTo=elapsed+ticks(a.duration);
        nextShot=elapsed;
        break;
      case 'boost': boostUntil=elapsed+500; break;
      case 'summon':
        if (!c.bronya) { warnings.add('非布洛妮娅，跳过重装大兔'); break; }
        rabbitUntil=elapsed+3000;
        warnings.add('重装大兔仅计天使惩戒，未计双星鼓动和残翼之晖');
        break;
      case 'finish':
        if (elapsed>=rabbitUntil) { warnings.add('重装大兔未在场，跳过天使惩戒'); break; }
        rabbitUntil=0;
        record({op:'trueDamage',before:total,damage:total*.30});
        impact('天使惩戒',total*.30);
        break;
      case 'pet':
        if (!petIds.includes(pet?.uid)) { warnings.add('使魔技能未生效或未实现'); break; }
        if (++petUses%3===0) petUntil=elapsed+ticks(pet.uid===7127?scale(pet,1,5,10):scale(pet,1,4,8));
        break;
    }
  }
  let cursor=0;
  for (;elapsed<length;elapsed++) {
    while (cursor<c.actions.length && ticks(c.actions[cursor].at)===elapsed) action(c.actions[cursor++]);
    if (activated>=0) {
      if ((elapsed-activated)%5===0 && !consume(weapons.indexOf(passage))) {
        activated=-1;
        warnings.add('恰卡纳的通道已耗尽弹药，增益结束');
      }
    }
    if (elapsed<firingTo && elapsed>=Math.floor(nextShot+1e-8)) fire(weapons[held]);
    const group=queue.get(elapsed);
    if (group) {
      for (const [weapon,count] of group) impact(weapon.title+'·粒子束',panel(weapon).expected*8.18,count);
      queue.delete(elapsed);
    }
    if (fixed && (elapsed+1)%5===0) impact(fixed.title+'·固定',80000);
    if (activated>=0 && /^(特殊|单兵火箭|放置-人形)/.test(weapons[held]?.baseType)) heldTicks++;
    if ((elapsed+1)%100===0) history.push({second:(elapsed+1)/100,total,hits,shots});
  }
  return {label:c.label, model:'single-target-v1', measured:false, calibrated:false, config:c,
    total,dps:total/c.seconds,peak,hits,shots,bySource,history,ammo,maxAmmo,coverage,
    warnings:[...warnings],assumptions,...(c.trace?{trace}:{})};
}
