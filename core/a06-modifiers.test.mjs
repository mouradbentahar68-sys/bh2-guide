import assert from 'node:assert/strict';
import test from 'node:test';
import { modifiers } from '../public/a06/modifiers.js';

const silver = { uid: 21132, title: '银之幻象', type: 'weapon', baseType: '单兵火箭', desc: '唯一装备' };
const spray = { uid: 21112, title: 'Rh-null', type: 'weapon', baseType: '喷雾-切换' };
const taurus = { uid: 40104, title: '空想星灵·金牛α', type: 'passiveSkill' };
const snow = { uid: 2993, title: '圣夜雪人', type: 'passiveSkill' };
const heart = { uid: 40287, title: '萌诶萌诶Q', type: 'passiveSkill' };

function badge(...descriptions) {
  return {
    uid: 101, title: '测试徽章', type: 'passiveSkill',
    skills: descriptions.map((maxLvDesc, i) => ({ title: '规则' + i, maxLvDesc })),
  };
}

test('银之幻象的两项突破独立，专属增益仅给布洛妮娅使用的本武器', () => {
  const context = { bronya: true, breaks: { 21132: [0, 5] } };
  const stats = modifiers([silver], silver, context);
  assert.equal(stats.atk, 750 + 275);
  assert.equal(stats.all, 275);
  assert.equal(modifiers([silver], silver, { bronya: false }).atk, 300);
  assert.equal(modifiers([silver], { ...silver, uid: 1 }, context).atk, 275);
  const support = modifiers([silver, spray], spray, context);
  assert.equal(support.atk, 0);
  assert.equal(support.all, 275);
  const lower = { ...silver, uid: 21131 };
  assert.equal(modifiers([lower], lower, { bronya: true }).atk, 525 + 175);
});

test('原装和备用同时携带才有首次易伤，9.09 秒时结束，唯一装备不重复加成', () => {
  const stats = options => modifiers([silver, silver], silver, { backup: [silver], ...options });
  assert.equal(stats({ time: 9.08 }).vulnerable, 300);
  assert.equal(stats({ time: 9.09 }).vulnerable, 0);
  assert.equal(stats({ inField: false }).vulnerable, 0);
  assert.equal(stats({ backup: [spray] }).vulnerable, 0);
  assert.equal(stats({}).all, 300);
  assert.equal(stats({}).coverage.length, 2);
  assert.match(stats({}).coverage[1].omitted[0], /重复/);
});

test('金牛与雪人区分手持、换武后的残留伤害和同名活动徽章', () => {
  for (const uid of [40104, 40105]) {
    const items = [{ ...taurus, uid }, snow];
    const context = { breaks: { [uid]: [5], 2993: [0] } };
    const held = modifiers(items, silver, context);
    assert.equal(held.atk, 110 + 250);
    assert.equal(held.weaponDamage, 300);
    assert.equal(held.all, -50);
    const lingering = modifiers(items, silver, { heldUid: spray.uid });
    assert.equal(lingering.atk, 0);
    assert.equal(lingering.weaponDamage, -30);
    assert.equal(lingering.all, -30);
    assert.equal(modifiers(items, spray).atk, 250);
  }
  assert.equal(modifiers([{ ...taurus, uid: 49265 }], silver).atk, 0);
  assert.equal(modifiers([{ ...snow, uid: 2992 }], silver).weaponDamage, 200);
});

test('A06 静态加成不重复计算主动喷雾、使魔或金牛阶梯，空武器可查询覆盖范围', () => {
  const items = [silver, spray, { uid: 21100 }, taurus, snow, heart, { uid: 7127 }];
  const out = modifiers(items, silver, { bronya: true, backup: [silver] });
  assert.equal(out.atk, 1570);
  assert.equal(out.all, 770);
  assert.equal(out.weaponDamage, 300);
  assert.equal(out.speed, 0);
  assert.equal(out.critRate, 0);
  assert.equal(out.coverage.length, items.length);
  assert.ok(out.coverage.every(row => row.status === 'partial'));
  const noWeapon = modifiers([heart, taurus, snow, badge('增加20%武器攻击力')], null, { breaks: { 40287: [0] } });
  assert.equal(noWeapon.atk, 0);
  assert.equal(noWeapon.weaponDamage, 0);
  assert.equal(noWeapon.all, 370);
});

test('完整语句支持常驻属性、固定攻击和负百分数，描述中的 0 破不被覆盖', () => {
  const item = badge('提升100(150)%全伤害，增加40(60)%全武器载弹量上限',
    '提升50(70)%武器攻击力', '增加700(900)点武器攻击力', '暴击率提高20(25)%',
    '提升40(50)%暴击伤害', '降低25(0)%攻速');
  const out = modifiers([item], silver, { breaks: { 101: [0, 5, 2, 0, 10, 6] } });
  assert.deepEqual(
    [out.all, out.ammo, out.atk, out.flatAtk, out.critRate, out.critDmg, out.speed],
    [100, 40, 60, 740, 20, 50, -10],
  );
  assert.equal(out.coverage[0].status, 'modeled');
});

test('类别、子类和多类限制分别匹配，武器自身暴击不转移给其他武器', () => {
  const item = badge('增加39.64(59.64)%单兵火箭类武器载弹量，提升40.72(50.72)%单兵火箭类武器攻速',
    '增加80(120)%放置-人形类武器伤害', '增加60(80)%手枪，自动步枪，狙击类武器伤害');
  const result = modifiers([item], silver);
  assert.equal(result.speed, 50.72);
  assert.equal(result.ammo, 59.64);
  assert.equal(result.weaponDamage, 0);
  assert.equal(modifiers([item], { baseType: '放置-人形' }).weaponDamage, 120);
  assert.equal(modifiers([item], { baseType: '放置-地雷' }).weaponDamage, 0);
  assert.equal(modifiers([item], { baseType: '狙击枪' }).weaponDamage, 80);
  const pistol = { ...badge('增加15(33)%该武器暴击率'), type: 'weapon', baseType: '手枪-速射' };
  assert.equal(modifiers([pistol], pistol).critRate, 33);
  assert.equal(modifiers([pistol], silver).critRate, 0);
});

test('包含条件的整条技能一律不作常驻，保留具体遗漏名称及部分覆盖状态', () => {
  const item = badge('提升100%全伤害，持续5秒', '命中后，增加300%暴击率', '提升100%攻速；最多叠加5层',
    '受到伤害时降低30%全伤害', '提升75%武器攻击力，击败敌人后移除此效果', '增加8%暴击伤害');
  const out = modifiers([item], silver);
  assert.equal(out.all, 0);
  assert.equal(out.speed, 0);
  assert.equal(out.critRate, 0);
  assert.equal(out.atk, 0);
  assert.equal(out.critDmg, 8);
  assert.equal(out.coverage[0].status, 'partial');
  assert.deepEqual(out.coverage[0].omitted, ['规则0', '规则1', '规则2', '规则3', '规则4']);
  assert.equal(modifiers([badge('触发后增加100%全伤害')], silver).coverage[0].status, 'base');
});

test('使魔只应用固有常驻技能，移速如实标为未计入', () => {
  const pet = { ...badge(), type: 'pet', skills: [
    { title: '主动', type: '奥义', maxLvDesc: '提高60%全伤害' },
    { title: '常驻', type: '固有', maxLvDesc: '提升角色30%移速，提升角色10%攻速' },
  ] };
  const result = modifiers([pet], silver);
  assert.equal(result.all, 0);
  assert.equal(result.speed, 10);
  assert.deepEqual(result.coverage[0].omitted, ['主动', '常驻·移速']);
});
