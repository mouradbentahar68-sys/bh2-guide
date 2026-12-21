// 校准回归页：直接跑 public/data/calibration-cases.json，不写死结果。
import { calcWithBuffs } from './calibrated.js';

const $ = sel => document.querySelector(sel);
const n = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const fmt = value => (value === undefined ? '—' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 }));

const fields = {
  panel: result => result.damage.panel,
  attack: result => result.attack.total,
  ammo: result => result.ammo.screen,
  single: result => result.single,
  critRate: result => result.crit.rate,
  critDmg: result => result.crit.dmgPanel,
};
const fieldLabel = {
  panel: '伤害提升 %',
  attack: '武器攻击',
  ammo: '屏幕载弹',
  single: '单次伤害',
  critRate: '暴击率 %',
  critDmg: '暴伤 %',
};

let merged = [];
let suite = null;
let byUid = new Map();
let traitDefs = [];

function buildTraitDefs() {
  traitDefs = [];
  for (const item of merged) {
    if (item.type !== 'pet') continue;
    for (const list of [item.characters, item.mega]) {
      for (const entry of (Array.isArray(list) ? list : [])) {
        if (!entry || entry.baseType !== 'character' || !entry.name || !entry.skill || !Array.isArray(entry.skill.props)) continue;
        if (!traitDefs.some(def => def.name === entry.name)) traitDefs.push({ name: entry.name, props: entry.skill.props });
      }
    }
  }
}

function templateOf(name) {
  return JSON.parse(JSON.stringify(suite.templates[name] || {}));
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

function render() {
  if (!suite) return;
  const rows = [];
  const notes = [];
  let failed = 0;
  let maxError = 0;
  let total = 0;
  for (const testCase of suite.cases) {
    const result = calcWithBuffs(buildOf(testCase), testCase.buffs || {});
    if (!result.supported) {
      rows.push(`<tr class="cal-case"><td colspan="5">${testCase.label}<span class="cal-note">不支持：${result.reason}</span></td></tr>`);
      failed++;
      continue;
    }
    const tolerance = testCase.tolerance ?? 0.002;
    const fieldsList = Object.entries(testCase.expect || {});
    const errors = [];
    rows.push(`<tr class="cal-case"><td colspan="5">${testCase.label}${testCase.note ? `<span class="cal-note">${testCase.note}</span>` : ''}</td></tr>`);
    for (const [key, expected] of fieldsList) {
      const model = fields[key] ? fields[key](result) : undefined;
      const error = expected ? model / expected - 1 : 0;
      const ok = Math.abs(error) <= tolerance;
      total++;
      if (!ok) failed++;
      errors.push(Math.abs(error));
      maxError = Math.max(maxError, Math.abs(error));
      rows.push(`<tr>
        <td class="cal-field">${fieldLabel[key] || key}</td>
        <td>${fmt(model)}</td>
        <td>${fmt(expected)}</td>
        <td class="${ok ? 'cal-ok' : 'cal-bad'}">${(error * 100).toFixed(3)}%</td>
        <td class="${ok ? 'cal-ok' : 'cal-bad'}">${ok ? '通过' : '偏差'}</td>
      </tr>`);
    }
    if (testCase.note) notes.push(testCase.note);
  }
  $('#cal-rows').innerHTML = rows.join('');
  const pass = total - failed;
  $('#cal-summary').textContent = `${suite.cases.length} 个案例 / ${total} 项，通过 ${pass} 项${failed ? `，偏差 ${failed} 项` : ''}；最大误差 ${(maxError * 100).toFixed(3)}%`;
  $('#cal-summary').className = failed ? 'cal-bad' : 'cal-ok';
  const uniqueNotes = [...new Set(notes)];
  $('#cal-notes').innerHTML = uniqueNotes.length
    ? `<h2>备注</h2><ul>${uniqueNotes.map(note => `<li>${note}</li>`).join('')}</ul>`
    : '';
}

async function load() {
  try {
    const [mergedRes, casesRes] = await Promise.all([
      fetch('/data/merged.json', { cache: 'no-cache' }),
      fetch('/data/calibration-cases.json', { cache: 'no-cache' }),
    ]);
    if (!mergedRes.ok || !casesRes.ok) throw new Error('数据加载失败');
    merged = await mergedRes.json();
    suite = await casesRes.json();
    byUid = new Map(merged.map(item => [item.uid, item]));
    buildTraitDefs();
    render();
  } catch (err) {
    $('#cal-summary').textContent = err.message || '加载失败';
    $('#cal-summary').className = 'cal-bad';
  }
}

$('#cal-reload').addEventListener('click', load);
load();
