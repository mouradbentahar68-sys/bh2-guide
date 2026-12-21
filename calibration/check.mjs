// 喷雾套校准回归：node calibration/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcWithBuffs } from '../public/calibrated.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const merged = JSON.parse(fs.readFileSync(path.join(root, 'public/data/merged.json'), 'utf8'));
const suite = JSON.parse(fs.readFileSync(path.join(root, 'public/data/calibration-cases.json'), 'utf8'));
const byUid = new Map(merged.map(item => [item.uid, item]));

const traitDefs = [];
for (const item of merged) {
  if (item.type !== 'pet') continue;
  for (const list of [item.characters, item.mega]) {
    for (const entry of (Array.isArray(list) ? list : [])) {
      if (!entry || entry.baseType !== 'character' || !entry.name || !entry.skill || !Array.isArray(entry.skill.props)) continue;
      if (!traitDefs.some(def => def.name === entry.name)) traitDefs.push({ name: entry.name, props: entry.skill.props });
    }
  }
}

function templateOf(name) {
  const template = suite.templates[name];
  if (!template) throw new Error(`未知模板 ${name}`);
  return JSON.parse(JSON.stringify(template));
}

function buildOf(testCase) {
  const mergedBuild = templateOf(testCase.base);
  for (const [key, value] of Object.entries(testCase.overrides || {})) {
    if (key === 'granted') mergedBuild.granted = { ...mergedBuild.granted, ...value };
    else mergedBuild[key] = value;
  }
  const item = uid => byUid.get(uid);
  return {
    weapons: (mergedBuild.weapons || []).map(item),
    badges: (mergedBuild.badges || []).map(item),
    costume: item(mergedBuild.costume),
    backupCostume: item(mergedBuild.backupCostume),
    pet: item(mergedBuild.pet),
    granted: mergedBuild.granted,
    breaks: mergedBuild.breaks,
    enhance: 99,
    characterId: 'akulia',
    traits: suite.traits,
    traitDefs,
  };
}

const fields = {
  panel: result => result.damage.panel,
  attack: result => result.attack.total,
  ammo: result => result.ammo.screen,
  single: result => result.single,
  critRate: result => result.crit.rate,
  critDmg: result => result.crit.dmgPanel,
};
const fmt = value => (value === undefined ? '—' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 }));

let failed = 0;
let maxError = 0;
console.log('案例'.padEnd(26), '项目'.padEnd(8), '模型'.padStart(16), '游戏'.padStart(16), '误差'.padStart(9), '状态');
console.log('-'.repeat(92));
for (const testCase of suite.cases) {
  const result = calcWithBuffs(buildOf(testCase), testCase.buffs || {});
  if (!result.supported) {
    console.log(testCase.label.padEnd(26), '不支持'.padEnd(8), result.reason);
    failed++;
    continue;
  }
  const tolerance = testCase.tolerance ?? 0.002;
  for (const [key, expected] of Object.entries(testCase.expect || {})) {
    const model = fields[key] ? fields[key](result) : undefined;
    const error = expected ? model / expected - 1 : 0;
    maxError = Math.max(maxError, Math.abs(error));
    const ok = Math.abs(error) <= tolerance;
    if (!ok) failed++;
    console.log(
      testCase.label.padEnd(26),
      key.padEnd(8),
      fmt(model).padStart(16),
      fmt(expected).padStart(16),
      `${(error * 100).toFixed(3)}%`.padStart(9),
      ok ? '通过' : '偏差'
    );
  }
}
console.log('-'.repeat(92));
console.log(`${suite.cases.length} 个案例，失败 ${failed} 项，最大误差 ${(maxError * 100).toFixed(3)}%`);
if (suite.cases.some(item => item.note)) {
  console.log('\n备注：');
  for (const testCase of suite.cases) {
    if (testCase.note) console.log(`- ${testCase.label}: ${testCase.note}`);
  }
}
process.exitCode = failed ? 1 : 0;
