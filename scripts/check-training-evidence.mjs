// Offline arithmetic checks of the A06 research notes. Does not run the simulator.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? new URL('../docs/training-evidence.json', import.meta.url);
const { groups, stars, sources, a06 } = JSON.parse(readFileSync(path, 'utf8'));
const { attack: a, bonus: b } = a06;
const unique = new Set(stars.map(s => s.star));
assert.equal(unique.size, 12);
for (const star of stars) assert.ok(groups[star.group] && sources[star.source]);
for (const entry of [a06, ...Object.values(groups)]) {
  for (const id of entry.sources) assert.ok(sources[id], '未收录的来源 ' + id);
}

const factor = pct => 1 + pct / 100;
const silver = Math.floor(a.silverBase * factor((a.plus + a.affinity) * a.pointPct));
assert.equal(silver, a.silverPanel);

function attack(rocket, stacks, passageOn, boostOn) {
  assert.ok(stacks >= 0 && stacks <= a.trinityCap);
  const main = (rocket ? silver : 0) + a.flatLink;
  const common = main * factor(a.linkPct) * factor(a.snowPct)
    * factor(stacks * a.trinityPctPerStack)
    * factor(stacks === a.trinityCap ? a.maxStackBonusPct : 0)
    * factor(passageOn ? a.passagePct : 0);
  return rocket ? common * factor(a.bronyaPct) * factor(a.silverSelfPct)
    * factor(a.silverFieldPct) * factor(a.taurusPct) * factor(boostOn ? a.boostPct : 0) : common;
}

function bonus(rh, projectile, bounce, flight, passage) {
  for (const n of [bounce, flight, passage]) {
    assert.ok(Number.isInteger(n) && n >= 0 && n <= b.capPerStackType);
  }
  return factor(rh ? b.rhPct : 0) * factor(projectile ? b.projectilePct : 0)
    * factor(bounce * b.bouncePctPerStack) * factor(flight * b.flightPctPerStack)
    * factor(passage * b.passagePctPerStack);
}

// Rates, critical chance, damage totals and hit counts are not fitted here.
const anchors = new Map();
assert.equal(a06.hypothesis.length, a06.observed.length);
const rows = a06.observed.map(([time, weapon, observed, , , display], i) => {
  const [stamp, stacks, passage, boost, window, ...status] = a06.hypothesis[i];
  assert.equal(time, stamp);
  const predicted = attack(weapon === 'rocket', stacks, passage, boost);
  const error = Math.abs(predicted - observed);
  assert.ok(error <= Math.max(0.51, observed * 1e-6), '攻击力超出复算容差 ' + time);
  const row = { time, weapon, observed, predicted, relativeError: error / observed };
  if (window) {
    const value = bonus(...status);
    if (!anchors.has(window)) anchors.set(window, { value, display, time });
    const base = anchors.get(window);
    if (time !== base.time) {
      const expected = (base.display + 100) * value / base.value - 100;
      const delta = Math.abs(expected - display) / (display + 100);
      assert.ok(delta < 1e-6, '伤害提升变化超出复算容差 ' + time);
      row.bonus = { anchor: base.time, display, expected, relativeError: delta };
    }
  }
  return row;
});
const rocket = rows.filter(r => r.weapon === 'rocket');
const ratios = rows.filter(r => r.bonus);
assert.equal(rocket.length, 12);
assert.equal(ratios.length, 10);
console.log(JSON.stringify({
  calibrated: false, sourceCount: Object.keys(sources).length,
  rocketSamples: rocket.length, maxRocketRelativeError: Math.max(...rocket.map(r => r.relativeError)),
  bonusRatios: ratios.length, maxBonusRelativeError: Math.max(...ratios.map(r => r.bonus.relativeError)),
  rows,
}, null, 2));
