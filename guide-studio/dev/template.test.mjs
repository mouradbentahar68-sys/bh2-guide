import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeMasterTemplate, describeMasterTemplate } from '../web/assets/master-template.js';
import { composeDocument } from '../web/assets/template.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const master = JSON.parse(fs.readFileSync(path.join(HERE, '../templates/star-rhythm-landscape.json'), 'utf8'));
const sectionTemplate = JSON.parse(fs.readFileSync(path.join(HERE, '../templates/squad-landscape-v1.json'), 'utf8'));
const portraitTemplate = JSON.parse(fs.readFileSync(path.join(HERE, '../templates/star-rhythm-portrait.json'), 'utf8'));
const buildTemplate = JSON.parse(fs.readFileSync(path.join(HERE, '../templates/star-rhythm-build-portrait.json'), 'utf8'));
const buildData = JSON.parse(fs.readFileSync(path.join(HERE, '../data/examples/shuiping-build.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(HERE, '../data/examples/shuiping-master.json'), 'utf8'));

const resolveIcon = name => {
  if (name === '不存在装备') return { ok: false, icon: null, reason: 'not_found', candidates: [] };
  return { ok: true, icon: { key: `k-${name.length}`, title: name, placeholder: false }, candidates: [], reason: 'title' };
};

test('母版 compose：画布、背景、槽位、图标数量', () => {
  const composed = composeMasterTemplate(master, data, { resolveIcon });
  const doc = composed.document;
  assert.equal(doc.canvas.width, 2560);
  assert.equal(doc.canvas.height, 1440);
  assert.equal(doc.background.color, '#eaf5fb');
  assert.ok(doc.layers.length > 100 && doc.layers.length < 300);
  assert.equal(composed.warnings.length, 0);
  const slotIds = new Set(composed.slots.map(slot => slot.slotId));
  for (const id of ['core.1', 'formula.1', 'formula.7', 'sets.1.anchor', 'sets.2.anchor', 'categories.1.1', 'categories.4.4', 'details.1.1', 'details.link.2']) {
    assert.ok(slotIds.has(id), `缺少槽位 ${id}`);
  }
  assert.equal(composed.slots.filter(slot => slot.slotId.startsWith('categories.1.')).length, 2);
});

test('母版 compose：查不到的装备放占位并警告，不冒充', () => {
  const copy = JSON.parse(JSON.stringify(data));
  copy.core.items[0] = { name: '不存在装备', label: '缺图' };
  const composed = composeMasterTemplate(master, copy, { resolveIcon });
  const warning = composed.warnings.find(item => item.name === '不存在装备');
  assert.ok(warning);
  assert.equal(warning.slot, 'core.1');
  const placeholder = composed.document.layers.find(layer => layer.role === 'icon-placeholder');
  assert.ok(placeholder);
});

test('母版 compose：优先级/来源生成装饰', () => {
  const composed = composeMasterTemplate(master, data, { resolveIcon });
  const borders = composed.document.layers.filter(layer => layer.role === 'border');
  const badges = composed.document.layers.filter(layer => layer.role === 'badge-text');
  assert.ok(borders.length >= 7, `边框 ${borders.length}`);
  assert.ok(badges.length >= 7, `角标 ${badges.length}`);
  assert.ok(borders.every(layer => layer.bindTo));
  assert.ok(['#c9a14a', '#e5484d', '#f5a623', '#4a7dff'].includes(borders[0].stroke));
});

test('母版 compose：立绘资产绑定', () => {
  const copy = JSON.parse(JSON.stringify(data));
  copy.portrait = 'portrait.png';
  const composed = composeMasterTemplate(master, copy, {
    resolveIcon,
    assetIds: { 'templates/assets/frost-bg.png': '11111111-1111-4111-8111-111111111111', 'portrait.png': '22222222-2222-4222-8222-222222222222' },
  });
  assert.equal(composed.document.background.assetId, '11111111-1111-4111-8111-111111111111');
  const portrait = composed.document.layers.find(layer => layer.slotId === 'portrait');
  assert.equal(portrait.assetId, '22222222-2222-4222-8222-222222222222');
  assert.equal(portrait.type, 'image');
});

test('旧三段式模板仍然可用', () => {
  const composed = composeDocument(sectionTemplate, {
    title: '测试',
    warning: '注意',
    combos: [{ title: '组合', icons: [{ name: '某装备', priority: 1, source: 'A' }], note: '备注' }],
    builds: [{ title: '配装', icons: [{ name: '某装备' }], note: '备注' }],
    details: ['细节'],
    aside: ['备注'],
  }, { resolveIcon });
  assert.equal(composed.document.canvas.width, 2560);
  assert.ok(composed.document.layers.length > 20);
  assert.ok(composed.slots.some(slot => slot.slotId === 'combos.1.icon-1'));
});

test('describeTemplate 输出元素与数据字段', () => {
  const description = describeMasterTemplate(master);
  assert.equal(description.id, 'star-rhythm-landscape');
  assert.equal(description.canvas.width, 2560);
  assert.equal(description.counts.iconSlot, 11);
  assert.ok(description.elements.some(element => element.slotId === 'formula.1'));
});

test('竖版母版：1440×2560、槽位齐全、层数受限', () => {
  const composed = composeMasterTemplate(portraitTemplate, data, { resolveIcon });
  const doc = composed.document;
  assert.equal(doc.canvas.width, 1440);
  assert.equal(doc.canvas.height, 2560);
  assert.ok(doc.layers.length > 80 && doc.layers.length < 300);
  assert.equal(composed.warnings.length, 0);
  const slotIds = new Set(composed.slots.map(slot => slot.slotId));
  for (const id of ['core.1', 'core.2', 'formula.1', 'formula.7', 'sets.1.anchor', 'sets.2.anchor', 'categories.4.4', 'details.link.2']) {
    assert.ok(slotIds.has(id), `缺少竖版槽位 ${id}`);
  }
  assert.ok(doc.layers.every(layer => layer.x >= -100 && layer.y >= -100));
  assert.ok(doc.layers.every(layer => layer.x <= 1540 && layer.y <= 2660));
});

test('竖版图例：核/①②③ + A–G 都渲染出来', () => {
  const composed = composeMasterTemplate(portraitTemplate, data, { resolveIcon });
  const names = composed.document.layers.map(layer => layer.name);
  ['图例 · 核', '图例 · ①', '图例 · ②', '图例 · ③', '图例 · A', '图例 · D', '图例 · F'].forEach(name => {
    assert.ok(names.includes(name), `缺少 ${name}`);
  });
  const coreBorders = composed.document.layers.filter(layer => layer.role === 'border' && layer.stroke === '#c9a14a');
  assert.ok(coreBorders.length >= 2);
});

test('配装表竖版：三列 + 徽章 + 使魔 + 角色', () => {
  const composed = composeMasterTemplate(buildTemplate, buildData, { resolveIcon });
  const doc = composed.document;
  assert.equal(doc.canvas.width, 1440);
  assert.equal(doc.canvas.height, 2560);
  assert.ok(doc.layers.length > 80 && doc.layers.length < 300);
  const slotIds = new Set(composed.slots.map(slot => slot.slotId));
  for (const id of ['core.1', 'clothes.1', 'mainc.3', 'support.6', 'badges.7', 'familiars.3']) {
    assert.ok(slotIds.has(id), `缺少配装表槽位 ${id}`);
  }
  const names = doc.layers.map(layer => layer.name);
  assert.ok(names.includes('角色 · 大鸭'));
  assert.ok(names.includes('备注 4'));
});
