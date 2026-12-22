import {runTraining} from './simulation.js';

// Combat seconds. The cut-ins and the apparent trigger cadence of the recording
// are not a game clock. This is an editable test rotation, not a touch log.
const preset = {
  label: 'A06 · 金牛火箭', seconds: 20, bronya: true, inField: true,
  weapons: [21132,21112,21100], badges: [40104,40287,2993],
  costume: 1452, pet: 7127, backup: [21132],
  unlimitedAmmo: false, trace: false, breaks: {},
  actions: [
    {at: .4, op:'use', slot:2}, {at:1, op:'use', slot:1},
    {at:2.7, op:'fire', slot:0, duration:.75}, {at:3.55, op:'boost'},
    {at:3.92, op:'fire', slot:0, duration:2.05}, {at:6.1, op:'summon'},
    {at:6.6, op:'pet'}, {at:7, op:'pet'}, {at:7.4, op:'pet'},
    {at:8.3, op:'fire', slot:0, duration:4.6}, {at:13.1, op:'boost'},
    {at:13.4, op:'fire', slot:0, duration:.65}, {at:14.5, op:'fire', slot:0, duration:2.35},
    {at:17, op:'finish'},
  ],
};
const validOps = new Set(['use','fire','boost','summon','pet','finish']);
function check(ok, message) { if (!ok) throw new TypeError(message); }
function record(o) { return o && typeof o==='object' && !Array.isArray(o); }
function range(n,a,b) { return Number.isInteger(n) && n>=a && n<=b; }

function resolve(data, byUid) {
  check(record(data),'方案必须是 JSON 对象');
  for (const key of Object.keys(data)) check(Object.hasOwn(preset,key),'未知参数 '+key);
  const config = structuredClone({...preset,...data});
  check(range(config.seconds,1,120),'seconds 必须为 1–120 的整数');
  check(typeof config.label==='string','label 必须为字符串');
  for (const flag of ['bronya','inField','trace','unlimitedAmmo']) check(typeof config[flag]==='boolean',flag+' 必须为布尔值');
  function pick(uid,type) {
    if (uid===null) return null;
    const item=byUid.get(uid);
    check(item,'找不到图鉴 UID '+uid);
    check(!type || item.type===type,uid+' 的类型应为 '+type);
    return item;
  }
  function slots(key,type,limit) {
    const list=config[key];
    check(Array.isArray(list) && list.length<=limit,key+' 需要长度不超过 '+limit+' 的数组');
    return list.map(uid=>pick(uid,type));
  }
  const weapons=slots('weapons','weapon',3);
  const badges=slots('badges','passiveSkill',3);
  const backup=slots('backup',null,8).filter(Boolean);
  const costume=pick(config.costume,'costume');
  const pet=pick(config.pet,'pet');
  const items=[...weapons, ...badges, costume, pet].filter(Boolean);
  check(record(config.breaks),'breaks 需要以 UID 为键的对象');
  for (const [uid,tiers] of Object.entries(config.breaks)) {
    check(byUid.has(Number(uid)) && String(Number(uid))===uid,'突破配置中有未知 UID '+uid);
    check(Array.isArray(tiers) && tiers.every(x=>range(x,0,10)),uid+' 的突破等级应为 0 至 10 的整数数组');
  }
  check(Array.isArray(config.actions) && config.actions.length<=500,'actions 最多 500 项');
  let previous=0;
  for (const a of config.actions) {
    check(record(a) && validOps.has(a.op),'未知动作 '+a?.op);
    check(Number.isFinite(a.at) && a.at>=previous,'动作时间 at 必须非负并按升序排列');
    previous=a.at;
    const usesSlot = ['fire','use'].includes(a.op);
    for (const k of Object.keys(a)) check(['at','op'].includes(k) || usesSlot && k==='slot' || a.op==='fire' && k==='duration','无效的动作参数 '+k);
    if (usesSlot) check(range(a.slot,0,2),'slot 为 0、1 或 2');
    if (a.op==='fire') check(Number.isFinite(a.duration) && a.duration>=.01 && a.duration<=120,'fire 需要 0.01–120 秒的 duration');
  }
  return {config, items, weapons, backup, badges, pet};
}

export function createLab(catalog) {
  check(Array.isArray(catalog) && catalog.length,'图鉴为空，请先运行 npm run update');
  const byUid=new Map(catalog.map(item=>[item.uid,item]));
  const simulate=(config={}) => runTraining(resolve(config,byUid));
  function compare(configs) {
    check(Array.isArray(configs) && range(configs.length,1,100),'compare 需要 1–100 套方案');
    const results=configs.map(simulate);
    const base=results[0].total;
    return results.map(result=>({...result,delta:result.total-base,ratio:base ? result.total/base : null}));
  }
  // Swap one slot, leaving the rest of the configuration unchanged. Preserve
  // catalog order and flag missing rules instead of declaring a "winner".
  function sweep(input) {
    check(record(input),'sweep 需要 {slot, uids?, query?, base?}');
    const {slot, uids, query='', base={}} = input;
    for (const k of Object.keys(input)) check(['slot','uids','query','base'].includes(k),'未知参数 '+k);
    check(typeof slot==='string' && /^(?:(weapons|badges)\.[0-2]|pet|costume)$/.test(slot),
      'slot 应为 weapons.0 至 weapons.2、badges.0 至 badges.2、pet 或 costume');
    check(typeof query==='string','query 必须为字符串');
    check(uids===undefined || (Array.isArray(uids) && uids.length && uids.length<=catalog.length),'uids 必须为非空 UID 数组');
    const [key,index]=slot.split('.');
    const type={weapons:'weapon',badges:'passiveSkill',costume:'costume',pet:'pet'}[key];
    const reference=simulate(base);
    const term=query.trim().toLowerCase();
    const candidates=uids ? uids.map(uid=>{
      const item=byUid.get(uid);
      check(item?.type===type,'UID '+uid+' 不存在或不适合 '+slot);
      return item;
    }) : catalog.filter(i=>i.type===type);
    const rows=[];
    for (const item of candidates) {
      if (term && ![item.title,item.baseType,item.seriesText].some(s=>s?.toLowerCase().includes(term))) continue;
      const next={...reference.config,trace:false};
      if (index===undefined) next[key]=item.uid;
      else {
        next[key]=Array.from({length:3},(_,i)=>next[key][i]??null);
        next[key][index]=item.uid;
      }
      const result=simulate(next);
      const rule=result.coverage.findLast(row=>row.uid===item.uid);
      rows.push({uid:item.uid,title:item.title,rarity:item.rarity,status:rule.status,
        omitted:rule.omitted,total:result.total,dps:result.dps,shots:result.shots,hits:result.hits,
        ratio:reference.total ? result.total/reference.total : null,
        warnings:result.warnings.filter(w=>!reference.warnings.includes(w))});
    }
    return {slot,reference,rows};
  }
  function search(query,limit=20) {
    const term=String(query).trim().toLowerCase();
    check(range(limit,1,200),'limit 为 1–200 的整数');
    const match=byUid.get(Number(term));
    return (match?[match]:catalog.filter(i=>[i.title,i.baseType,i.seriesText].some(t=>t?.toLowerCase().includes(term))))
      .slice(0,limit).map(({uid,title,type,baseType,rarity,cost,damageMaxLv,ammoMaxLv,fireRateMaxLv,skills})=>
        ({uid,title,type,baseType,rarity,cost,damageMaxLv,ammoMaxLv,fireRateMaxLv,
          skills:skills?.map(s=>({title:s.title,description:s.maxLvDesc || s.desc}))}));
  }
  // Kept outside the simulator: no recorded damage enters the calculation.
  function validate() {
    const result = simulate();
    const observed = {total:5.805502e21, hits:15460, peak:1.240889e21};
    const prior = 4.136804e21;
    return {
      model:result.model, calibrated:false,
      reference:'A06 训练室 01:54.22，面板 20 秒，单目标防守、加速冷却、血量等级 15',
      comparison:Object.fromEntries(Object.entries(observed).map(([key,value])=>[key,{
        observed:value, predicted:result[key], predictedOverObserved:result[key]/value,
      }])),
      finish:{previousTotal:prior, observedPeak:observed.peak, observedRatio:observed.peak/prior,
        hypothesis:0.30, otherHitsInFrame:19},
      limitations:['参考录屏使用 +99 武器，模型用图鉴满级值。突破、动作时刻及技能覆盖也有差异。',...result.warnings],
    };
  }
  return {get preset(){return structuredClone(preset);},catalog,simulate,compare,search,sweep,validate};
}

let pending;
export function getLab() {
  if (!pending) pending = fetch('../data/merged.json').then(response=>{
    if (!response.ok) throw new Error('图鉴尚未生成，请先运行 npm run update');
    return response.json();
  }).then(createLab).catch(error=>{pending=null; throw error;});
  return pending;
}
