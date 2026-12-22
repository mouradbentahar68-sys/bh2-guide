import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {createLab} from '../public/a06/lab.js';
import {equipment} from '../public/a06/equipment.js';
import {skills} from '../public/a06/skills.js';
import {rooms} from '../public/a06/rooms.js';
import {keys, steps, origin} from '../public/a06/sequence.js';

// Self-contained fixtures allow the tests to run before downloading merged.json.
const gun={uid:1,type:'weapon',title:'测试手枪',damageMaxLv:100,fireRateMaxLv:2,ammoMaxLv:3,criticalRate:0,skills:[]};
const silver={...gun,uid:21132,baseType:'单兵火箭',title:'银之幻象',damageType:'power'};
const lab=createLab([gun,silver,
  {...gun,uid:21100,title:'恰卡纳的通道'}, {...gun,uid:21112,title:'Rh-null'},
  {uid:40287,title:'萌诶萌诶Q',type:'passiveSkill'}, {uid:40104,type:'passiveSkill',title:'空想星灵·金牛α'},
  {uid:2993,title:'圣夜雪人',type:'passiveSkill'}, {uid:7127,title:'普洛姆特·午夜狂欢',type:'pet'},
  {uid:1452,title:'奈亚拉幻形',type:'costume'}]);
const plain={weapons:[1],badges:[],pet:null,costume:null,backup:[],seconds:3,actions:[{at:0,op:'fire',slot:0,duration:2}]};

test('训练室 · 弹药上限、固定时间窗和独立试算',()=>{
  const results=lab.compare([plain,{...plain,unlimitedAmmo:true},plain]);
  assert.deepEqual(results[0],results[2]);
  assert.deepEqual(results.map(r=>r.total),[300,400,300]);
  assert.equal(results[1].ratio,4/3);
  assert.equal(results[0].shots,3);
  assert.equal(results[0].ammo[0],0);
  assert.equal(lab.simulate({...plain,seconds:1}).total,200);
  assert.equal(lab.compare([{...plain,actions:[]},plain])[1].ratio,null);
});
test('训练室 · 持续光束停火后仍命中，六秒结束',()=>{
  const shot={...plain,weapons:[21132],seconds:8,actions:[{at:0,op:'fire',slot:0,duration:.01}]};
  const result=lab.simulate(shot);
  assert.equal(result.shots,1);
  assert.equal(result.hits,2+2*60);
  assert.ok(result.history[3].total>result.history[2].total);
  assert.equal(result.history[6].total,result.history[7].total);
  assert.equal(lab.simulate({...shot,bronya:false}).hits,60);
  assert.equal(lab.simulate({...shot,backup:[21132]}).total,result.total*4);
  assert.equal(lab.simulate({...shot,backup:[21132],inField:false}).total,result.total);
});
test('训练室 · 惩戒按触发前累计值结算，离场后不能重复释放',()=>{
  const result=lab.simulate({...plain,trace:true,actions:[{op:'summon',at:0},...plain.actions,{op:'finish',at:1.4},{op:'finish',at:2}]});
  assert.equal(result.total,390);
  assert.equal(result.bySource['天使惩戒'],90);
  assert.equal(result.trace.filter(e=>e.op==='trueDamage').length,1);
  assert.equal(lab.simulate({...plain,actions:[...plain.actions,{op:'finish',at:2}]}).total,300);
});
test('训练室 · 试算无攻击且无徽章时为零，固定伤害独立触发',()=>{
  const idle={...plain,seconds:20,weapons:[],actions:[]};
  assert.equal(lab.simulate(idle).total,0);
  assert.equal(lab.simulate({...idle,badges:[40287]}).total,32000000);
});
test('训练室 · 图鉴、校验、可复现结果、实测隔离',()=>{
  assert.equal(lab.search('21132')[0].title,'银之幻象');
  assert.equal(lab.search('测试手枪')[0].uid,1);
  const v=lab.validate();
  assert.equal(v.calibrated,false);
  assert.ok(Math.abs(v.finish.observedRatio-.30)<.0001);
  assert.notEqual(v.comparison.total.predicted,v.comparison.total.observed);
  assert.deepEqual(lab.simulate(),lab.simulate(lab.preset));
  for (const bad of [{weapons:[123]},{weapons:[2993]},{seconds:0},{seconds:2.2},{actions:[{at:0,op:'fire',slot:1}]},{breaks:{1:[100]}},{action:[]}]){
    assert.throws(()=>lab.simulate(bad));
  }
  assert.throws(()=>lab.compare(Array(101).fill({})));
});
test('训练室 · 单槽遍历保持其他配置不变，返回覆盖信息',()=>{
  const {rows,reference}=lab.sweep({slot:'weapons.0',base:plain,uids:[1,21132]});
  assert.deepEqual(rows.map(i=>i.uid),[1,21132]);
  assert.equal(rows[0].ratio,1);
  assert.equal(rows[1].total,lab.simulate({...plain,weapons:[21132]}).total);
  assert.deepEqual(reference.config,lab.simulate(plain).config);
  assert.equal(lab.sweep({slot:'badges.2',query:'雪人',base:plain}).rows[0].uid,2993);
  assert.throws(()=>lab.sweep({slot:'badges.8'}));
  assert.throws(()=>lab.sweep({slot:'weapons.0',uids:[2993]}));
});
test('训练室 · 页面、操作时间和按钮区域有效',async()=>{
  const pages={...equipment,...skills,...rooms};
  const check=([x,y,w,h])=>assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=2622 && y+h<=1206);
  for (const [id,p] of Object.entries(pages)) {
    await access(new URL('../public/a06/frames/'+id+'.webp',import.meta.url));
    for(const [target,,...rect] of p.areas){
      check(rect);
      assert.ok(pages[target] || [':back',':missing',':stats'].includes(target),id+' → '+target);
    }
    for(const direction of [p.up,p.down]) if(direction) assert.ok(pages[direction]);
  }
  for(const [i,step] of steps.entries()){
    check(keys[step.key].slice(1));
    assert.ok(step.stop>(steps[i-1]?.at??origin) && step.at>=step.stop && step.until<114.2);
  }
});
