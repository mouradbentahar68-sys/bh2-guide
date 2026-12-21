/*
 * ops.js — AI 可调用的 document 操作层。
 *
 * 设计目标：
 * 1. 每次调用都是「整份 document + 一批 op」→「新的整份 document + 每个 op 的图层 id」；
 * 2. 纯函数、无 DOM、无网络，浏览器与 Node（CLI / 本地服务器）共用同一套语义；
 * 3. 同一批 op 重放不会重复添加图层（opId 幂等）；
 * 4. 失败时整批回滚：先 clone，全部成功才返回新文档。
 *
 * 图层约定：
 * - 图标边框：type=rect, role='border', bindTo=<icon id>，同步跟随图标移动/缩放。
 * - 来源角标：type=rect 的 role='badge-bg' + type=text 的 role='badge-text'，同样 bindTo。
 * - 这些只是普通 rect/text，导出 PNG 与线上校验都不需要新图层类型。
 */

import {
  createTextLayer, createRectLayer, createLineLayer, createIconLayer,
} from './document.js';

export const PRIORITY_COLORS = {
  0: '#c9a14a',
  1: '#e5484d',
  2: '#f5a623',
  3: '#4a7dff',
  core: '#c9a14a',
  secondary: '#f5a623',
  optional: '#4a7dff',
};

export const PRIORITY_LABELS = {
  0: '绝对核心',
  1: '最高优先',
  2: '次优先',
  3: '过渡',
};

export const SOURCE_COLORS = {
  A: '#c2410c', B: '#a16207', C: '#15803d', D: '#0e7490',
  E: '#1d4ed8', F: '#7e22ce', G: '#be123c',
};

const clone = value => JSON.parse(JSON.stringify(value));
const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class OpsError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = 'OpsError';
    this.code = code;
    this.details = details;
  }
}

function shortHash(text) {
  let hash = 5381;
  const source = String(text);
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash + source.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

function autoOpId(op, index) {
  return `auto-${index}-${shortHash(JSON.stringify(op))}`;
}

function charWidth(character) {
  return /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/.test(character) ? 1 : 0.56;
}

function textWidth(text, fontSize) {
  let units = 0;
  for (const character of String(text)) units += charWidth(character);
  return units * fontSize;
}

export function estimateTextHeight(text, { w = 800, fontSize = 48, lineHeight = 1.25, padding = 12 } = {}) {
  const usable = Math.max(fontSize * 2, Number(w) || 0);
  let lines = 0;
  for (const paragraph of String(text ?? '').split('\n')) {
    const width = textWidth(paragraph, fontSize);
    lines += Math.max(1, Math.ceil(width / usable));
  }
  return Math.ceil(lines * fontSize * lineHeight + padding);
}

function resolveTarget(doc, target, role = 'target') {
  if (target === undefined || target === null) {
    throw new OpsError('missing_target', `缺少 ${role}`, { target });
  }
  if (typeof target === 'string') {
    const layer = doc.layers.find(item => item.id === target);
    if (layer) return layer;
    const bySlot = doc.layers.filter(item => item.slotId && item.slotId === target);
    if (bySlot.length === 1) return bySlot[0];
    if (bySlot.length > 1) throw new OpsError('ambiguous_target', `槽位「${target}」匹配到多个图层`, { target, ids: bySlot.map(item => item.id) });
    const byName = doc.layers.filter(item => item.name === target);
    if (byName.length === 1) return byName[0];
    if (byName.length > 1) throw new OpsError('ambiguous_target', `名称「${target}」匹配到多个图层`, { target, ids: byName.map(item => item.id) });
    throw new OpsError('target_not_found', `找不到图层 ${target}`, { target });
  }
  if (typeof target === 'number') {
    const layer = doc.layers[target];
    if (!layer) throw new OpsError('target_not_found', `找不到第 ${target} 层`, { target });
    return layer;
  }
  if (typeof target === 'object') {
    if (target.id) return resolveTarget(doc, target.id, role);
    if (target.slotId) return resolveTarget(doc, target.slotId, role);
    if (typeof target.index === 'number') return resolveTarget(doc, target.index, role);
    if (target.name) {
      const matches = doc.layers.filter(item => item.name === target.name);
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) throw new OpsError('ambiguous_target', `名称「${target.name}」匹配到多个图层`, { target, ids: matches.map(item => item.id) });
      throw new OpsError('target_not_found', `找不到图层「${target.name}」`, { target });
    }
  }
  throw new OpsError('invalid_target', '图层定位方式不支持', { target });
}

function descendants(doc, hostId) {
  const ids = new Set([hostId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const layer of doc.layers) {
      if (!ids.has(layer.id) && layer.bindTo && ids.has(layer.bindTo)) {
        ids.add(layer.id);
        changed = true;
      }
    }
  }
  ids.delete(hostId);
  return ids;
}

/** 让边框、角标跟随宿主图层。宿主移动/缩放后必须调用。 */
function containerSlotRect(container, index) {
  const spec = container.container || {};
  const cols = Math.max(1, Number(spec.cols) || 4);
  const slotW = Math.max(20, Number(spec.slotW) || 86);
  const slotH = Math.max(20, Number(spec.slotH) || 104);
  const gapX = Math.max(0, Number(spec.gapX ?? spec.gap) || 0);
  const gapY = Math.max(0, Number(spec.gapY ?? spec.gap) || 0);
  const padX = Math.max(0, Number(spec.padX ?? spec.pad) || 0);
  const padY = Math.max(0, Number(spec.padY ?? spec.pad) || 0);
  const col = index % cols;
  const row = Math.floor(index / cols);
  const contentW = cols * slotW + (cols - 1) * gapX;
  const offsetX = (container.w - contentW) / 2;
  return {
    x: container.x + offsetX + col * (slotW + gapX),
    y: container.y + padY + row * (slotH + gapY),
    w: slotW,
    h: slotH,
  };
}

export function syncBoundLayers(doc, hostId) {
  const host = doc.layers.find(layer => layer.id === hostId);
  if (!host) return doc;
  const nested = [];
  for (const layer of doc.layers) {
    if (layer.bindTo !== hostId) continue;
    if (host.role === 'container' && layer.role === 'slot-item') {
      const index = Number.isFinite(layer.bind?.slot) ? layer.bind.slot : 0;
      const slot = containerSlotRect(host, index);
      const itemSize = Math.max(20, Number(host.container?.itemSize) || 62);
      layer.w = itemSize;
      layer.h = itemSize;
      layer.x = slot.x + (slot.w - itemSize) / 2;
      layer.y = slot.y + (Number(host.container?.itemOffsetY) || 0);
      layer.visible = host.visible !== false;
      nested.push(layer.id);
      continue;
    }
    if (layer.bind?.mode === 'offset') {
      layer.x = host.x + (Number(layer.bind.dx) || 0);
      layer.y = host.y + (Number(layer.bind.dy) || 0);
      layer.visible = host.visible !== false;
      continue;
    }
    if (layer.role === 'border') {
      const inset = Number.isFinite(layer.bind?.inset) ? layer.bind.inset : 6;
      layer.x = host.x - inset;
      layer.y = host.y - inset;
      layer.w = Math.max(2, host.w + inset * 2);
      layer.h = Math.max(2, host.h + inset * 2);
      layer.rotation = host.rotation || 0;
    } else if (layer.role === 'tag' || layer.bind?.mode === 'corner' || layer.bind?.mode === 'tag') {
      // 条件标签：右侧标签沿右上角向下叠；白毛等左侧标签贴左上角向下叠。
      const side = layer.bind?.side === 'left' ? 'left' : 'right';
      const slot = Number.isFinite(layer.bind?.slot) ? layer.bind.slot : 0;
      const step = layer.h;
      layer.x = host.x + (side === 'left' ? -layer.w / 2 : host.w - layer.w / 2);
      layer.y = host.y - layer.h / 2 + slot * step;
      layer.visible = host.visible !== false;
    } else if (layer.role === 'name' || layer.bind?.mode === 'name') {
      // 装备名称：水平居中，固定在图标下方
      const gap = Number.isFinite(layer.bind?.gap) ? layer.bind.gap : 5;
      layer.x = host.x + (host.w - layer.w) / 2 + (Number(layer.bind?.dx) || 0);
      layer.y = host.y + host.h + gap;
      layer.visible = host.visible !== false;
    } else {
      const anchor = layer.bind?.anchor || 'tr';
      const gap = Number.isFinite(layer.bind?.gap) ? layer.bind.gap : 8;
      let x = host.x;
      let y = host.y;
      if (anchor.includes('r')) x = host.x + host.w - layer.w + gap;
      if (anchor.includes('l')) x = host.x - gap;
      if (anchor.includes('b')) y = host.y + host.h - layer.h + gap;
      if (anchor.includes('t')) y = host.y - gap;
      layer.x = x;
      layer.y = y;
      layer.visible = host.visible !== false;
    }
  }
  const border = doc.layers.find(layer => layer.bindTo === hostId && layer.role === 'border');
  if (border) {
    const radius = Number.isFinite(border.radius) ? border.radius : 20;
    border.radius = clamp(radius, 0, 300);
  }
  for (const id of nested) syncBoundLayers(doc, id);
  return doc;
}

function addBorder(doc, host, { color = '#e5484d', strokeWidth = 8, inset = 5, radius } = {}) {
  const layer = createRectLayer({
    name: `边框 · ${host.name || '图标'}`.slice(0, 32),
    x: host.x - inset,
    y: host.y - inset,
    w: host.w + inset * 2,
    h: host.h + inset * 2,
    fill: 'transparent',
    stroke: color,
    strokeWidth,
    radius: radius ?? Math.round(Math.min(host.w, host.h) * 0.18),
    opacity: 1,
  });
  layer.role = 'border';
  layer.bindTo = host.id;
  layer.bind = { inset };
  layer.locked = true;
  return layer;
}

function addBadge(doc, host, { text = 'A', color = '#1d2433', anchor = 'tr', gap = 8, size = 34 } = {}) {
  const background = createRectLayer({
    name: `角标 · ${text}`.slice(0, 32),
    x: host.x + host.w - size + gap,
    y: host.y - gap,
    w: size,
    h: size * 0.78,
    fill: color,
    stroke: '#ffffff',
    strokeWidth: 3,
    radius: 9,
  });
  background.role = 'badge-bg';
  background.bindTo = host.id;
  background.bind = { anchor, gap };
  background.locked = true;

  const label = createTextLayer(String(text).slice(0, 2), {
    name: `角标文字 · ${text}`.slice(0, 32),
    x: host.x + host.w - size + gap,
    y: host.y - gap,
    w: size,
    h: size * 0.78,
    fontSize: Math.round(size * 0.5),
    fontWeight: 800,
    color: '#ffffff',
    textAlign: 'center',
    lineHeight: 1,
  });
  label.role = 'badge-text';
  label.bindTo = host.id;
  label.bind = { anchor, gap };
  label.locked = true;
  label.opacity = 1;
  return [background, label];
}

function priorityColor(value) {
  if (value === undefined || value === null || value === '') return null;
  const key = String(value).toLowerCase();
  return PRIORITY_COLORS[key] || null;
}

export function resolvePriority(value) {
  if (value === undefined || value === null || value === '') return null;
  const key = String(value).toLowerCase();
  if (['0', 'core', '核', '绝对核心'].includes(key)) return { level: 0, color: PRIORITY_COLORS[0], label: PRIORITY_LABELS[0] };
  if (['1', '最高优先', '核心', '必带'].includes(key)) return { level: 1, color: PRIORITY_COLORS[1], label: PRIORITY_LABELS[1] };
  if (['2', 'secondary', '次优先', '优先'].includes(key)) return { level: 2, color: PRIORITY_COLORS[2], label: PRIORITY_LABELS[2] };
  if (['3', 'optional', '补强', '可选', '过渡'].includes(key)) return { level: 3, color: PRIORITY_COLORS[3], label: PRIORITY_LABELS[3] };
  return null;
}

const COMMON_PATCH = ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'visible', 'locked', 'name'];
const TYPE_PATCH = {
  text: ['text', 'fontSize', 'color', 'fontWeight', 'textAlign', 'lineHeight', 'fontFamily', 'autoHeight'],
  rect: ['fill', 'stroke', 'strokeWidth', 'radius'],
  image: ['iconKey', 'assetId', 'fit'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'strokeWidth', 'arrowEnd'],
};

function applyPatch(doc, layer, patch) {
  if (!patch || typeof patch !== 'object') throw new OpsError('invalid_patch', 'patch 必须是对象');
  const allowed = new Set([...COMMON_PATCH, ...(TYPE_PATCH[layer.type] || [])]);
  const geometryChanged = ['x', 'y', 'w', 'h'].some(key => key in patch);
  for (const [key, value] of Object.entries(patch)) {
    if (!allowed.has(key)) throw new OpsError('invalid_patch', `图层类型 ${layer.type} 不支持字段 ${key}`, { key });
    if (layer.type === 'image' && key === 'iconKey' && value !== undefined) {
      if (typeof value !== 'string' || !value.trim()) throw new OpsError('invalid_patch', 'iconKey 必须是非空字符串');
    }
    if (['x', 'y', 'w', 'h', 'fontSize', 'strokeWidth'].includes(key) && !isFiniteNumber(value)) {
      throw new OpsError('invalid_patch', `${key} 必须是数字`);
    }
    layer[key] = value;
  }
  if (geometryChanged && layer.bindTo) {
    // 子图层自身被手动改坐标时，解除绑定，避免被宿主同步覆盖。
    delete layer.bindTo;
    delete layer.bind;
    delete layer.role;
  }
  return layer;
}

function opAddText(doc, op) {
  const fontSize = op.fontSize ?? 48;
  const w = op.w ?? 800;
  const autoHeight = op.autoHeight !== false;
  const text = String(op.text ?? '');
  const h = op.h ?? (autoHeight ? estimateTextHeight(text, { w, fontSize, lineHeight: op.lineHeight ?? 1.25 }) : Math.round(fontSize * 1.6));
  const layer = createTextLayer(text, {
    name: op.name || '文字',
    x: op.x ?? 120, y: op.y ?? 120, w, h,
    fontSize, color: op.color, fontWeight: op.fontWeight, textAlign: op.textAlign,
    lineHeight: op.lineHeight, fontFamily: op.fontFamily, opacity: op.opacity,
    rotation: op.rotation,
  });
  layer.autoHeight = autoHeight;
  if (op.locked) layer.locked = true;
  doc.layers.push(layer);
  return [layer.id];
}

function opAddRect(doc, op) {
  const layer = createRectLayer({
    name: op.name || '色块',
    x: op.x ?? 120, y: op.y ?? 120, w: op.w ?? 400, h: op.h ?? 240,
    fill: op.fill, stroke: op.stroke, strokeWidth: op.strokeWidth, radius: op.radius,
    opacity: op.opacity, rotation: op.rotation,
  });
  if (op.locked) layer.locked = true;
  doc.layers.push(layer);
  return [layer.id];
}

function opAddLine(doc, op) {
  const layer = createLineLayer(
    op.x1 ?? 100, op.y1 ?? 100, op.x2 ?? 400, op.y2 ?? 100,
    { name: op.name || '线条', stroke: op.stroke, strokeWidth: op.strokeWidth, arrowEnd: op.arrowEnd, opacity: op.opacity },
  );
  doc.layers.push(layer);
  return [layer.id];
}

/** 给图标加优先级边框 / 来源角标，返回新增图层 id。模板与 op 共用。 */
export function decorateIcon(doc, host, { priority, source, borderColor, borderWidth, borderInset, radius, badgeAnchor, badgeGap, badgeSize, badgeColor } = {}) {
  const ids = [];
  const resolved = resolvePriority(priority);
  if (resolved || borderColor) {
    const border = addBorder(doc, host, {
      color: borderColor || resolved.color,
      strokeWidth: borderWidth ?? 8,
      inset: borderInset ?? 5,
      radius,
    });
    doc.layers.push(border);
    ids.push(border.id);
  }
  if (source !== undefined && source !== null && source !== '') {
    const letter = String(source).trim().toUpperCase().slice(0, 2);
    const badge = addBadge(doc, host, {
      text: letter,
      color: badgeColor || SOURCE_COLORS[letter] || '#1d2433',
      anchor: badgeAnchor || 'tr',
      gap: badgeGap ?? 8,
      size: badgeSize ?? 34,
    });
    doc.layers.push(...badge);
    ids.push(...badge.map(item => item.id));
  }
  return ids;
}

function opAddIcon(doc, op, context) {
  let key = op.iconKey || op.key;
  let title = op.title || op.name || '';
  if (!key) {
    if (!title) throw new OpsError('missing_icon', 'addIcon 需要 iconKey 或装备名 name/title');
    if (typeof context.resolveIcon !== 'function') throw new OpsError('icon_lookup_unavailable', '当前环境没有装备名查询表，请改用 iconKey');
    const resolved = context.resolveIcon(title);
    if (!resolved?.ok) {
      throw new OpsError(resolved?.reason === 'ambiguous' ? 'ambiguous_icon' : 'icon_not_found',
        `装备名「${title}」${resolved?.reason === 'ambiguous' ? '对应多个图标，请改用 iconKey' : '没有找到对应图标'}`,
        { query: title, candidates: resolved?.candidates || [] });
    }
    key = resolved.icon.key;
    title = resolved.icon.title || title;
  }
  const w = op.w ?? 190;
  const h = op.h ?? w;
  const layer = createIconLayer(String(key), title || `图标 ${key}`, {
    x: op.x ?? 200, y: op.y ?? 200, w, h, fit: op.fit,
    rotation: op.rotation, opacity: op.opacity,
  });
  if (op.locked) layer.locked = true;
  doc.layers.push(layer);
  const ids = [layer.id];
  ids.push(...decorateIcon(doc, layer, {
    priority: op.priority,
    source: op.source,
    borderColor: op.borderColor,
    borderWidth: op.borderWidth,
    borderInset: op.borderInset,
    radius: op.radius,
    badgeAnchor: op.badgeAnchor,
    badgeGap: op.badgeGap,
    badgeSize: op.badgeSize,
    badgeColor: op.badgeColor,
  }));
  return ids;
}

function opSetBorder(doc, op) {
  const host = resolveTarget(doc, op.target, 'target');
  if (host.type !== 'image' && host.type !== 'rect' && host.type !== 'text') {
    throw new OpsError('invalid_target', '边框只能加到图标/色块/文字图层上');
  }
  const existing = doc.layers.find(layer => layer.bindTo === host.id && layer.role === 'border');
  const priority = resolvePriority(op.priority);
  const color = op.color || op.stroke || priority?.color || '#e5484d';
  if (existing) {
    existing.stroke = color;
    if (op.strokeWidth !== undefined) existing.strokeWidth = op.strokeWidth;
    if (op.radius !== undefined) existing.radius = op.radius;
    existing.visible = op.visible !== false;
    if (op.remove) {
      doc.layers = doc.layers.filter(layer => layer !== existing);
      return [];
    }
    return [existing.id];
  }
  if (op.remove) return [];
  const border = addBorder(doc, host, {
    color,
    strokeWidth: op.strokeWidth ?? 8,
    inset: op.inset ?? 5,
    radius: op.radius,
  });
  border.visible = op.visible !== false;
  doc.layers.push(border);
  return [border.id];
}

function opSetBadge(doc, op) {
  const host = resolveTarget(doc, op.target, 'target');
  const existing = doc.layers.filter(layer => layer.bindTo === host.id && (layer.role === 'badge-bg' || layer.role === 'badge-text'));
  if (op.remove) {
    doc.layers = doc.layers.filter(layer => !existing.includes(layer));
    return [];
  }
  const text = String(op.text ?? op.letter ?? 'A').trim().slice(0, 2) || 'A';
  const color = op.color || SOURCE_COLORS[text.toUpperCase()] || '#1d2433';
  if (existing.length) {
    const background = existing.find(layer => layer.role === 'badge-bg');
    const label = existing.find(layer => layer.role === 'badge-text');
    if (background) {
      background.fill = color;
      if (op.size) { background.w = op.size; background.h = op.size * 0.78; }
    }
    if (label) {
      label.text = text;
      if (op.size) { label.w = op.size; label.h = op.size * 0.78; label.fontSize = Math.round(op.size * 0.5); }
    }
    if (op.anchor || op.gap !== undefined) {
      for (const layer of existing) layer.bind = { ...(layer.bind || {}), anchor: op.anchor || layer.bind?.anchor || 'tr', gap: op.gap ?? layer.bind?.gap ?? 8 };
    }
    syncBoundLayers(doc, host.id);
    return existing.map(layer => layer.id);
  }
  const badge = addBadge(doc, host, { text, color, anchor: op.anchor || 'tr', gap: op.gap ?? 8, size: op.size ?? 34 });
  doc.layers.push(...badge);
  return badge.map(layer => layer.id);
}

function opMove(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  const x = op.x !== undefined ? op.x : (op.dx !== undefined ? layer.x + op.dx : layer.x);
  const y = op.y !== undefined ? op.y : (op.dy !== undefined ? layer.y + op.dy : layer.y);
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) throw new OpsError('invalid_op', 'move 需要 x/y 或 dx/dy');
  const dx = x - layer.x;
  const dy = y - layer.y;
  layer.x = x;
  layer.y = y;
  for (const child of doc.layers) {
    if (child.bindTo === layer.id && child.role !== 'border') {
      child.x += dx;
      child.y += dy;
    }
  }
  syncBoundLayers(doc, layer.id);
  return [layer.id];
}

function opResize(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  if (!isFiniteNumber(op.w) && !isFiniteNumber(op.h)) throw new OpsError('invalid_op', 'resize 需要 w 或 h');
  if (isFiniteNumber(op.w)) layer.w = Math.max(1, op.w);
  if (isFiniteNumber(op.h)) layer.h = Math.max(1, op.h);
  syncBoundLayers(doc, layer.id);
  return [layer.id];
}

function opReorder(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  const index = doc.layers.indexOf(layer);
  doc.layers.splice(index, 1);
  if (op.to === 'front') doc.layers.push(layer);
  else if (op.to === 'back') doc.layers.unshift(layer);
  else if (isFiniteNumber(op.to)) doc.layers.splice(clamp(op.to, 0, doc.layers.length), 0, layer);
  else throw new OpsError('invalid_op', 'reorder.to 需要 front/back/数字');
  return [layer.id];
}

function opRemove(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  const removeIds = descendants(doc, layer.id);
  removeIds.add(layer.id);
  doc.layers = doc.layers.filter(item => !removeIds.has(item.id));
  return [];
}

function opDuplicate(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  const group = doc.layers.filter(item => item.id === layer.id || (item.bindTo && descendants(doc, layer.id).has(item.id)));
  const idMap = new Map();
  const copies = group.map(item => {
    const copy = clone(item);
    copy.id = `dup-${shortHash(`${item.id}-${JSON.stringify(op)}`)}-${idMap.size}`;
    idMap.set(item.id, copy.id);
    copy.locked = false;
    return copy;
  });
  for (const copy of copies) {
    if (copy.bindTo && idMap.has(copy.bindTo)) copy.bindTo = idMap.get(copy.bindTo);
    copy.x += op.dx ?? 28;
    copy.y += op.dy ?? 28;
  }
  doc.layers.push(...copies);
  return copies.map(item => item.id);
}

function opAlign(doc, op) {
  const targets = Array.isArray(op.targets) ? op.targets.map(target => resolveTarget(doc, target, 'targets')) : [];
  if (targets.length === 0) throw new OpsError('invalid_op', 'align 需要 targets 数组');
  const bounds = targets.reduce((acc, layer) => ({
    left: Math.min(acc.left, layer.x),
    top: Math.min(acc.top, layer.y),
    right: Math.max(acc.right, layer.x + layer.w),
    bottom: Math.max(acc.bottom, layer.y + layer.h),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  for (const layer of targets) {
    const dx = op.mode === 'left' ? bounds.left - layer.x
      : op.mode === 'right' ? bounds.right - (layer.x + layer.w)
        : op.mode === 'center' ? (bounds.left + bounds.right) / 2 - (layer.x + layer.w / 2) : 0;
    const dy = op.mode === 'top' ? bounds.top - layer.y
      : op.mode === 'bottom' ? bounds.bottom - (layer.y + layer.h)
        : op.mode === 'middle' ? (bounds.top + bounds.bottom) / 2 - (layer.y + layer.h / 2) : 0;
    if (!dx && !dy) continue;
    layer.x += dx;
    layer.y += dy;
    syncBoundLayers(doc, layer.id);
  }
  return targets.map(layer => layer.id);
}

function opArrange(doc, op) {
  const targets = Array.isArray(op.targets) ? op.targets.map(target => resolveTarget(doc, target, 'targets')) : [];
  if (targets.length === 0) throw new OpsError('invalid_op', 'arrange 需要 targets 数组');
  const columns = Math.max(1, op.columns || 1);
  const cellW = Number.isFinite(op.cellW) ? op.cellW : Math.max(...targets.map(layer => layer.w));
  const cellH = Number.isFinite(op.cellH) ? op.cellH : Math.max(...targets.map(layer => layer.h));
  const gap = Array.isArray(op.gap) ? op.gap : [op.gap ?? 20, op.gap ?? 20];
  const gapX = Number.isFinite(gap[0]) ? gap[0] : 20;
  const gapY = Number.isFinite(gap[1]) ? gap[1] : gapX;
  const originX = Number.isFinite(op.x) ? op.x : Math.min(...targets.map(layer => layer.x));
  const originY = Number.isFinite(op.y) ? op.y : Math.min(...targets.map(layer => layer.y));
  const stretch = op.stretch === true;
  targets.forEach((layer, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    if (stretch) { layer.w = cellW; layer.h = cellH; }
    layer.x = originX + column * (cellW + gapX);
    layer.y = originY + row * (cellH + gapY);
    syncBoundLayers(doc, layer.id);
  });
  return targets.map(layer => layer.id);
}

function opUpdate(doc, op) {
  const layer = resolveTarget(doc, op.target, 'target');
  applyPatch(doc, layer, op.patch);
  if (layer.bindTo) syncBoundLayers(doc, layer.bindTo);
  return [layer.id];
}

const HANDLERS = {
  addText: opAddText,
  addRect: opAddRect,
  addLine: opAddLine,
  addIcon: opAddIcon,
  setBorder: opSetBorder,
  setBadge: opSetBadge,
  move: opMove,
  resize: opResize,
  reorder: opReorder,
  remove: opRemove,
  duplicate: opDuplicate,
  align: opAlign,
  arrange: opArrange,
  update: opUpdate,
  setText(doc, op) {
    const layer = resolveTarget(doc, op.target, 'target');
    if (layer.type !== 'text') throw new OpsError('invalid_target', 'setText 只能用于文字图层');
    layer.text = String(op.text ?? '');
    if (layer.autoHeight !== false) {
      layer.h = estimateTextHeight(layer.text, { w: layer.w, fontSize: layer.fontSize, lineHeight: layer.lineHeight });
    }
    return [layer.id];
  },
  replaceIcon(doc, op, context) {
    const layer = resolveTarget(doc, op.target, 'target');
    if (layer.type !== 'image') throw new OpsError('invalid_target', 'replaceIcon 只能用于图标图层');
    if (!op.iconKey && !op.name) throw new OpsError('missing_icon', 'replaceIcon 需要 iconKey 或 name');
    if (op.iconKey) {
      layer.iconKey = String(op.iconKey);
      if (op.title) layer.name = String(op.title).slice(0, 32);
      return [layer.id];
    }
    const resolved = typeof context.resolveIcon === 'function' ? context.resolveIcon(op.name) : null;
    if (!resolved?.ok) {
      throw new OpsError(resolved?.reason === 'ambiguous' ? 'ambiguous_icon' : 'icon_not_found',
        `装备名「${op.name}」${resolved?.reason === 'ambiguous' ? '对应多个图标，请改用 iconKey' : '没有找到对应图标'}`,
        { query: op.name, candidates: resolved?.candidates || [] });
    }
    layer.iconKey = String(resolved.icon.key);
    layer.name = String(resolved.icon.title || op.name).slice(0, 32);
    return [layer.id];
  },
};

/**
 * 应用一批 op。
 * @param {object} document 原文档（不会被修改）
 * @param {Array} ops
 * @param {{resolveIcon?: Function, applied?: object}} context
 *   applied: { [opId]: { ids: string[] } } 已执行过的 op，命中时直接复用结果
 * @returns {{document: object, results: Array, applied: Array<{opId:string, ids:string[]}>, changed: boolean}}
 */
export function applyOps(document, ops, { resolveIcon = null, applied = {} } = {}) {
  if (!document || !Array.isArray(document.layers)) throw new OpsError('invalid_document', 'document 缺少 layers');
  if (!Array.isArray(ops) || ops.length === 0) throw new OpsError('invalid_ops', 'ops 必须是非空数组');
  if (ops.length > 200) throw new OpsError('too_many_ops', '一次最多 200 个 op');
  const next = clone(document);
  const results = [];
  const appliedEntries = [];
  let changed = false;

  ops.forEach((op, index) => {
    if (!op || typeof op !== 'object' || Array.isArray(op)) throw new OpsError('invalid_op', `第 ${index} 个 op 不是对象`);
    const name = op.op || op.type;
    if (!HANDLERS[name]) throw new OpsError('unknown_op', `未知 op: ${name}`, { index, op: name });
    const opId = String(op.opId || autoOpId(op, index));
    const previous = applied[opId];
    if (previous) {
      results.push({ index, opId, ok: true, skipped: true, ids: previous.ids || [] });
      return;
    }
    try {
      const ids = HANDLERS[name](next, op, { resolveIcon }) || [];
      results.push({ index, opId, ok: true, ids });
      appliedEntries.push({ opId, ids, op: name });
      changed = true;
    } catch (error) {
      if (error instanceof OpsError) {
        error.details = { ...error.details, index, opId };
        throw error;
      }
      throw new OpsError('op_failed', error?.message || 'op 执行失败', { index, opId });
    }
  });

  return { document: next, results, applied: appliedEntries, changed };
}
