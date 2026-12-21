import test from 'node:test';
import assert from 'node:assert/strict';

import {
  loadEquipIndex,
  normalizeEquipName,
  resolveEquip,
  searchEquips,
} from '../data/equip-lookup.mjs';

const index = loadEquipIndex();

test('index shape: generated entries and byTitle are consistent', () => {
  assert.equal(index.version, 1);
  assert.equal(index.count, Object.keys(index.equips).length);
  assert.ok(index.count > 4000, `expected a full index, got ${index.count}`);

  for (const [title, keys] of Object.entries(index.byTitle)) {
    assert.ok(Array.isArray(keys) && keys.length > 0, `empty key list for ${title}`);
    for (const key of keys) {
      assert.ok(index.equips[key], `byTitle references missing key ${key}`);
      assert.equal(index.equips[key].title, title);
    }
  }
});

test('exact title hit returns one equip with key and part', () => {
  const result = resolveEquip('阿贝利希干扰者', { index });

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'title');
  assert.equal(result.equip.key, '457');
  assert.equal(result.equip.title, '阿贝利希干扰者');
  assert.equal(result.equip.rarity, 5);
  assert.equal(result.equip.type, 'weapon');
  assert.equal(result.equip.part, '放置');
  assert.deepEqual(result.candidates, []);
});

test('duplicate title picks the highest rarity', () => {
  const result = resolveEquip('M617左轮手枪', { index });

  assert.equal(result.ok, true);
  assert.equal(result.equip.key, '004');
  assert.equal(result.equip.rarity, 4);
  assert.deepEqual(index.byTitle['M617左轮手枪'], ['004', '003', '002', '001']);
});

test('same title / same top rarity is ambiguous and never guesses', () => {
  const result = resolveEquip('倪克斯之眼', { index });

  assert.equal(result.ok, false);
  assert.equal(result.equip, null);
  assert.equal(result.reason, 'ambiguous');
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates.map((candidate) => candidate.key), ['554', '555']);
  for (const candidate of result.candidates) {
    assert.deepEqual(Object.keys(candidate).sort(), ['key', 'rarity', 'title', 'type']);
    assert.equal(candidate.title, '倪克斯之眼');
    assert.equal(candidate.rarity, 6);
    assert.equal(candidate.type, 'weapon');
  }
});

test('alias resolves through its target title list', () => {
  const result = resolveEquip('黑星', { index });

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'alias');
  assert.equal(result.equip.key, '603');
  assert.equal(result.equip.title, '誓约的黑星');
  assert.equal(result.equip.rarity, 6);
});

test('full-width/half-width parentheses and case are normalized', () => {
  const fullWidth = resolveEquip('手枪砖家（初段）', { index });
  const halfWidth = resolveEquip('手枪砖家(初段)', { index });
  const lowerCase = resolveEquip('ak47', { index });

  assert.equal(fullWidth.ok, true);
  assert.equal(fullWidth.equip.key, halfWidth.equip.key);
  assert.equal(fullWidth.equip.key, '264');

  assert.equal(lowerCase.ok, true);
  assert.equal(lowerCase.equip.key, '048');
  assert.equal(lowerCase.equip.title, 'AK47');
  assert.equal(normalizeEquipName('  A（B）  '), 'a(b)');
});

test('explicit key wins over a conflicting name', () => {
  const result = resolveEquip('AK47', { key: '134', index });

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'key');
  assert.equal(result.equip.key, '134');
  assert.equal(result.equip.title, '索尔之锤');
});

test('rarity option narrows a duplicate title and reports a miss', () => {
  const oneStar = resolveEquip('M617左轮手枪', { rarity: 1, index });
  const missing = resolveEquip('M617左轮手枪', { rarity: 9, index });

  assert.equal(oneStar.ok, true);
  assert.equal(oneStar.equip.key, '001');
  assert.equal(oneStar.equip.rarity, 1);

  assert.equal(missing.ok, false);
  assert.equal(missing.equip, null);
  assert.equal(missing.reason, 'not_found');
  assert.deepEqual(missing.candidates, []);
});

test('unknown title returns not_found without candidates', () => {
  const result = resolveEquip('不存在的装备XYZ', { index });

  assert.equal(result.ok, false);
  assert.equal(result.equip, null);
  assert.equal(result.reason, 'not_found');
  assert.deepEqual(result.candidates, []);
});

test('searchEquips does substring matching with a limit', () => {
  const results = searchEquips('左轮', { limit: 2, index });

  assert.equal(results.length, 2);
  assert.ok(results.every((equip) => equip.title.includes('左轮')));
  assert.equal(results[0].key, '004');
  assert.ok(results.every((equip) => typeof equip.key === 'string' && equip.part));
  assert.deepEqual(searchEquips('   ', { index }), []);
});

test('alias may target several titles; highest rarity still wins', () => {
  const aliases = {
    aliases: {
      '测试组合': ['AK47', '索尔之锤'],
    },
  };
  const result = resolveEquip('测试组合', { index, aliases });

  assert.equal(result.ok, true);
  assert.equal(result.reason, 'alias');
  assert.equal(result.equip.key, '134');
  assert.equal(result.equip.title, '索尔之锤');
  assert.equal(result.equip.rarity, 6);
});
