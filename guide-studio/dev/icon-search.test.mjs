import test from 'node:test';
import assert from 'node:assert/strict';
import { attachAliasesToSearch } from '../web/assets/icon-lookup.js';

test('别名会追加到 search，支持中文/希腊字母搜索', () => {
  const icons = [
    { key: '4405', title: '空想星灵·水瓶β', search: '空想星灵·水瓶β 希腊 passiveSkill 4405' },
    { key: '21040', title: '雷鸣萨迦', search: '雷鸣萨迦 角色 light 21040' },
  ];
  attachAliasesToSearch(icons, { 水瓶β: ['空想星灵·水瓶β'], 雷鸣: ['雷鸣萨迦'] });
  assert.ok(icons[0].search.includes('水瓶β'));
  assert.ok(icons[1].search.includes('雷鸣'));
  const query = '水瓶β'.toLowerCase();
  assert.ok(icons[0].search.toLowerCase().includes(query));
});

test('重复调用不会重复追加', () => {
  const icons = [{ key: '1', title: '某装备', search: '某装备 1' }];
  attachAliasesToSearch(icons, { 小名: ['某装备'] });
  attachAliasesToSearch(icons, { 小名: ['某装备'] });
  assert.equal(icons[0].search.split('小名').length - 1, 1);
});
