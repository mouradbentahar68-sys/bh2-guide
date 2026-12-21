import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateMasterTemplate, validateGuideData } from '../web/assets/template-validate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const template = JSON.parse(fs.readFileSync(path.join(HERE, '../templates/star-rhythm-landscape.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(HERE, '../data/examples/shuiping-master.json'), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

test('当前母版和数据都能通过校验', () => {
  assert.equal(validateMasterTemplate(template).ok, true);
  assert.equal(validateGuideData(data).ok, true);
});

test('母版：缺 size / 重复 slotId / 越界坐标都能报出来', () => {
  const broken = clone(template);
  const icon = broken.elements.find(element => element.kind === 'iconSlot');
  delete icon.size;
  const copy = broken.elements.find(element => element.kind === 'text');
  copy.slotId = template.elements.find(element => element.kind === 'iconSlot').slotId;
  const out = broken.elements.find(element => element.kind === 'portrait');
  out.x = 99999;
  const result = validateMasterTemplate(broken);
  assert.equal(result.ok, false);
  const messages = result.errors.map(item => item.message).join(' | ');
  assert.match(messages, /size/);
  assert.match(messages, /slotId 重复/);
  assert.match(messages, /坐标超出画布/);
});

test('母版：缺 elements 直接失败', () => {
  const result = validateMasterTemplate({ id: 'x', canvas: { width: 2560, height: 1440 }, elements: [] });
  assert.equal(result.ok, false);
});

test('数据：priority/source 非法时报错', () => {
  const broken = clone(data);
  broken.formula[0].priority = 9;
  broken.formula[1].source = 'Z';
  const result = validateGuideData(broken);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(item => item.path.includes('priority')));
  assert.ok(result.errors.some(item => item.path.includes('source')));
});

test('数据：多余项给 warning 而不是 error', () => {
  const bigger = clone(data);
  bigger.categories.push({ title: '⑤ 额外', icons: [{ name: '某装备' }] });
  bigger.sets.push({ label: '第三组', icons: [{ name: '某装备' }] });
  const result = validateGuideData(bigger);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some(text => text.includes('categories')));
  assert.ok(result.warnings.some(text => text.includes('sets')));
});

test('数据：类型错误直接失败', () => {
  const broken = clone(data);
  broken.title = '';
  broken.sets = 'nope';
  broken.categories = [{ icons: 'nope' }];
  const result = validateGuideData(broken);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(item => item.path === 'title'));
  assert.ok(result.errors.some(item => item.path === 'sets'));
  assert.ok(result.errors.some(item => item.path.startsWith('categories.0')));
});

test('数据：priority 支持“核”', () => {
  const copy = clone(data);
  copy.formula[0].priority = '核';
  assert.equal(validateGuideData(copy).ok, true);
});
