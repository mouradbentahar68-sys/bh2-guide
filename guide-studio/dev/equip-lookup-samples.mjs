/**
 * Manual spot-check: resolve ten real titles from merged.json and print the
 * result. Run with:
 *   node guide-studio/dev/equip-lookup-samples.mjs
 */

import { loadEquipIndex, resolveEquip, searchEquips } from '../data/equip-lookup.mjs';

const index = loadEquipIndex();

const titles = [
  'M617左轮手枪',
  '倪克斯之眼',
  'AK47',
  '阿贝利希干扰者',
  '手枪砖家（初段）',
  '空想星灵·水瓶α',
  '誓约的黑星',
  '⑨',
  '-( ￣▽￣)つロ 乾杯~',
  '索尔之锤',
];

console.log(`equip-index: ${index.count} entries, generated at ${index.generatedAt}\n`);

for (const [position, title] of titles.entries()) {
  const result = resolveEquip(title, { index });
  const equip = result.equip;
  const summary = equip
    ? `key=${equip.key} rarity=${equip.rarity} part=${equip.part}`
    : `reason=${result.reason} candidates=${result.candidates.map((item) => item.key).join(',') || '-'}`;
  console.log(`${String(position + 1).padStart(2)}. ${title} -> ${result.ok ? 'OK' : 'NO'} ${summary}`);
  if (equip && equip.title !== title) console.log(`    resolved title: ${equip.title}`);
}

const alias = resolveEquip('黑星', { index });
console.log(
  `\nalias 黑星 -> ${alias.ok ? `key=${alias.equip.key} title=${alias.equip.title}` : alias.reason}`,
);

const search = searchEquips('水瓶', { limit: 5, index });
console.log('\nsearch 水瓶:');
for (const equip of search) {
  console.log(`  ${equip.key}  ${equip.title}  ${equip.rarity}★  ${equip.type}/${equip.part}`);
}
