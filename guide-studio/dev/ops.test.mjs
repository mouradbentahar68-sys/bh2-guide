import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyDocument } from '../web/assets/document.js';
import { applyOps, OpsError } from '../web/assets/ops.js';

const base = () => createEmptyDocument({ width: 2560, height: 1440 });

const resolveIcon = name => {
  if (name === '水瓶α') return { ok: true, icon: { key: '4404', title: '空想星灵·水瓶α' }, candidates: [], reason: 'title' };
  if (name === '重名装备') {
    return {
      ok: false, icon: null, reason: 'ambiguous',
      candidates: [{ key: '1', title: '重名装备', rarity: 6 }, { key: '2', title: '重名装备', rarity: 6 }],
    };
  }
  return { ok: false, icon: null, reason: 'not_found', candidates: [] };
};

const byRole = (doc, role) => doc.layers.filter(layer => layer.role === role);

test('addText / setText 自适应高度', () => {
  const { document } = applyOps(base(), [
    { op: 'addText', text: '一行很长的测试文字', x: 10, y: 20, w: 200, fontSize: 40, opId: 't1' },
  ]);
  const text = document.layers[0];
  assert.equal(text.type, 'text');
  assert.equal(text.autoHeight, true);
  assert.ok(text.h > 0);
  const { document: next } = applyOps(document, [{ op: 'setText', target: text.id, text: '短', opId: 't2' }]);
  assert.equal(next.layers[0].text, '短');
  assert.ok(next.layers[0].h <= text.h);
});

test('opId 幂等：重放不新增图层', () => {
  const first = applyOps(base(), [{ op: 'addIcon', name: '水瓶α', x: 100, y: 100, opId: 'same-1' }], { resolveIcon });
  assert.equal(first.document.layers.length, 1);
  const applied = Object.fromEntries(first.applied.map(item => [item.opId, { ids: item.ids }]));
  const replay = applyOps(first.document, [{ op: 'addIcon', name: '水瓶α', x: 100, y: 100, opId: 'same-1' }], { resolveIcon, applied });
  assert.equal(replay.changed, false);
  assert.equal(replay.document.layers.length, 1);
  assert.equal(replay.results[0].skipped, true);
  assert.deepEqual(replay.results[0].ids, first.results[0].ids);
});

test('优先级边框与来源角标绑定图标，移动/缩放跟随', () => {
  const { document } = applyOps(base(), [
    { op: 'addIcon', name: '水瓶α', x: 100, y: 100, w: 160, h: 160, priority: 1, source: 'A', opId: 'icon-1' },
  ], { resolveIcon });
  const icon = document.layers.find(layer => layer.type === 'image');
  const border = byRole(document, 'border')[0];
  const badge = byRole(document, 'badge-bg')[0];
  assert.ok(icon && border && badge);
  assert.equal(border.bindTo, icon.id);
  assert.equal(border.stroke, '#e5484d');
  assert.equal(badge.bindTo, icon.id);

  const moved = applyOps(document, [{ op: 'move', target: icon.id, dx: 50, dy: 30, opId: 'm1' }]).document;
  const movedBorder = moved.layers.find(layer => layer.id === border.id);
  assert.equal(movedBorder.x, icon.x + 50 - 5);
  assert.equal(movedBorder.y, icon.y + 30 - 5);

  const resized = applyOps(moved, [{ op: 'resize', target: icon.id, w: 200, h: 200, opId: 'r1' }]).document;
  const resizedBorder = resized.layers.find(layer => layer.id === border.id);
  assert.equal(resizedBorder.w, 210);
  assert.equal(resizedBorder.h, 210);
});

test('重名装备拒绝猜图标并返回候选', () => {
  assert.throws(
    () => applyOps(base(), [{ op: 'addIcon', name: '重名装备', x: 0, y: 0 }], { resolveIcon }),
    error => error instanceof OpsError && error.code === 'ambiguous_icon' && error.details.candidates.length === 2,
  );
});

test('任一 op 失败整批回滚', () => {
  const original = base();
  const snapshot = JSON.stringify(original);
  assert.throws(() => applyOps(original, [
    { op: 'addText', text: '先加一层', x: 0, y: 0 },
    { op: 'noSuchOp' },
  ]));
  assert.equal(JSON.stringify(original), snapshot);
});

test('删除宿主会带走边框和角标', () => {
  const { document } = applyOps(base(), [
    { op: 'addIcon', name: '水瓶α', x: 0, y: 0, priority: 2, source: 'B', opId: 'icon-2' },
  ], { resolveIcon });
  const icon = document.layers[0];
  assert.equal(document.layers.length, 4);
  const removed = applyOps(document, [{ op: 'remove', target: icon.id, opId: 'del-1' }]).document;
  assert.equal(removed.layers.length, 0);
});

test('复制图标会带上装饰并重绑', () => {
  const { document } = applyOps(base(), [
    { op: 'addIcon', name: '水瓶α', x: 0, y: 0, priority: 1, source: 'C', opId: 'icon-3' },
  ], { resolveIcon });
  const icon = document.layers[0];
  const { document: copied } = applyOps(document, [{ op: 'duplicate', target: icon.id, dx: 10, dy: 10, opId: 'dup-1' }]);
  const copy = copied.layers.find(layer => layer.type === 'image' && layer.id !== icon.id);
  assert.ok(copy);
  assert.equal(copied.layers.filter(layer => layer.bindTo === copy.id).length, 3);
});

test('reorder / align 生效', () => {
  const { document } = applyOps(base(), [
    { op: 'addText', text: 'A', x: 0, y: 0, w: 100, h: 40, opId: 'a' },
    { op: 'addText', text: 'B', x: 500, y: 0, w: 100, h: 40, opId: 'b' },
  ]);
  const [a, b] = document.layers;
  const front = applyOps(document, [{ op: 'reorder', target: a.id, to: 'front', opId: 'o1' }]).document;
  assert.equal(front.layers.at(-1).id, a.id);
  const back = applyOps(front, [{ op: 'reorder', target: a.id, to: 'back', opId: 'o2' }]).document;
  assert.equal(back.layers[0].id, a.id);
  const aligned = applyOps(document, [{ op: 'align', targets: [a.id, b.id], mode: 'center', opId: 'o3' }]).document;
  const centers = aligned.layers.map(layer => layer.x + layer.w / 2);
  assert.equal(centers[0], centers[1]);
});

test('未知字段的 update 会被拒绝', () => {
  const { document } = applyOps(base(), [{ op: 'addText', text: 'A', x: 0, y: 0, opId: 'x1' }]);
  assert.throws(
    () => applyOps(document, [{ op: 'update', target: document.layers[0].id, patch: { hacked: 1 } }]),
    error => error instanceof OpsError && error.code === 'invalid_patch',
  );
});

test('arrange 把多个图层排成两列', () => {
  const { document } = applyOps(base(), [
    { op: 'addText', text: 'A', x: 0, y: 0, w: 100, h: 40, opId: 'g1' },
    { op: 'addText', text: 'B', x: 300, y: 0, w: 100, h: 40, opId: 'g2' },
    { op: 'addText', text: 'C', x: 0, y: 300, w: 100, h: 40, opId: 'g3' },
    { op: 'addText', text: 'D', x: 300, y: 300, w: 100, h: 40, opId: 'g4' },
  ]);
  const ids = document.layers.map(layer => layer.id);
  const arranged = applyOps(document, [{
    op: 'arrange', targets: ids, columns: 2, x: 100, y: 100, cellW: 200, cellH: 50, gap: [10, 20], stretch: true,
  }]).document;
  const positions = arranged.layers.map(layer => [layer.x, layer.y, layer.w, layer.h]);
  assert.deepEqual(positions, [
    [100, 100, 200, 50], [310, 100, 200, 50],
    [100, 170, 200, 50], [310, 170, 200, 50],
  ]);
});

test('核优先级生成金色边框', () => {
  const { document } = applyOps(base(), [
    { op: 'addIcon', name: '水瓶α', x: 10, y: 10, priority: '核', opId: 'core-1' },
  ], { resolveIcon });
  const border = document.layers.find(layer => layer.role === 'border');
  assert.equal(border.stroke, '#c9a14a');
});
