import fs from 'node:fs';
import path from 'node:path';

/**
 * ops 幂等记录 + 回滚快照。只由本地服务器单进程写。
 * 结构：
 * { schema: 1, guides: { [guideId]: { applied: {opId: {ids, op, at}}, undo: [{document, version, at}] } } }
 */
export function createOpsStore(file) {
  let state = { schema: 1, guides: {} };
  if (file && fs.existsSync(file)) {
    try {
      state = JSON.parse(fs.readFileSync(file, 'utf8')) || state;
    } catch {
      state = { schema: 1, guides: {} };
    }
  }
  state.guides = state.guides || {};

  const save = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);
  };
  const entry = guideId => {
    state.guides[guideId] = state.guides[guideId] || { applied: {}, undo: [] };
    return state.guides[guideId];
  };

  return {
    appliedFor(guideId) {
      return { ...(state.guides[guideId]?.applied || {}) };
    },
    appliedList(guideId) {
      return Object.entries(state.guides[guideId]?.applied || {})
        .map(([opId, value]) => ({ opId, ...value }))
        .sort((a, b) => String(a.at).localeCompare(String(b.at)));
    },
    record(guideId, entries, beforeDocument, version) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const current = entry(guideId);
      const at = new Date().toISOString();
      for (const item of entries) {
        current.applied[item.opId] = { ids: item.ids || [], op: item.op, at };
      }
      // 只保留最近 400 条 opId，避免无限增长。
      const keys = Object.keys(current.applied);
      if (keys.length > 400) {
        for (const key of keys.slice(0, keys.length - 400)) delete current.applied[key];
      }
      if (beforeDocument) {
        current.undo.push({ document: beforeDocument, version, at });
        if (current.undo.length > 10) current.undo.splice(0, current.undo.length - 10);
      }
      save();
    },
    undoDepth(guideId) {
      return state.guides[guideId]?.undo.length || 0;
    },
    peek(guideId) {
      const current = state.guides[guideId];
      return current?.undo.length ? current.undo[current.undo.length - 1] : null;
    },
    pop(guideId) {
      const current = state.guides[guideId];
      if (!current || !current.undo.length) return null;
      const snapshot = current.undo.pop();
      save();
      return snapshot;
    },
  };
}
