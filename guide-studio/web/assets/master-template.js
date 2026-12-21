/*
 * master-template.js — 「星灵节奏榜」横版母版的声明式渲染器。
 *
 * 与 template.js 的 section 模式不同，这里用扁平的 elements 列表：
 * 每个元素都有绝对坐标和 data 绑定，1:1 校准只需要改 JSON 里的数字。
 * 元素类型：text / rect / line / ribbon / badge / iconSlot / iconGrid /
 *          dashedRect / bracketNote / portrait
 */

import { createEmptyDocument, createTextLayer, createRectLayer, createLineLayer, createIconLayer, createUploadedImageLayer } from './document.js';
import { decorateIcon } from './ops.js';

const clone = value => JSON.parse(JSON.stringify(value));

function themeColor(template, token, fallback = '#1b1b1f') {
  if (typeof token !== 'string') return fallback;
  if (token.startsWith('#') || token.startsWith('rgb')) return token;
  return template?.theme?.colors?.[token] || fallback;
}

function getPath(object, path) {
  if (!path) return undefined;
  return String(path).split('.').reduce((value, key) => {
    if (value === undefined || value === null) return undefined;
    const index = /^\d+$/.test(key) ? Number(key) : key;
    return value[index];
  }, object);
}

function asEntry(value) {
  if (!value) return null;
  if (typeof value === 'string') return { name: value };
  return value;
}

function entryName(entry) {
  return entry?.name || entry?.title || entry?.key || '';
}

function pushText(doc, template, el, content, { name, slotId } = {}) {
  const layer = createTextLayer(String(content ?? ''), {
    name: name || el.name || '文字',
    x: el.x, y: el.y, w: el.w, h: el.h ?? Math.round((el.fontSize ?? 28) * 1.4),
    fontSize: el.fontSize ?? 28,
    fontWeight: el.fontWeight ?? 600,
    color: themeColor(template, el.color, '#1b1b1f'),
    textAlign: el.align || 'left',
    lineHeight: el.lineHeight ?? 1.3,
    fontFamily: template.theme?.fontFamily,
    opacity: el.opacity ?? 1,
  });
  layer.autoHeight = el.autoHeight === true;
  if (el.skewX) layer.skewX = el.skewX;
  if (el.rotation) layer.rotation = el.rotation;
  if (slotId) layer.slotId = slotId;
  doc.layers.push(layer);
  return layer;
}

function pushRect(doc, template, el, { fill, stroke, radius, dashed, strokeWidth } = {}) {
  const layer = createRectLayer({
    name: el.name || '色块',
    x: el.x, y: el.y, w: el.w, h: el.h,
    fill: fill ?? themeColor(template, el.fill, '#ffffff'),
    stroke: stroke ?? themeColor(template, el.stroke, 'transparent'),
    strokeWidth: strokeWidth ?? el.strokeWidth ?? 0,
    radius: radius ?? el.radius ?? 0,
    opacity: el.opacity ?? 1,
  });
  if (dashed || el.dashed) layer.dashed = true;
  if (el.skewX) layer.skewX = el.skewX;
  if (el.rotation) layer.rotation = el.rotation;
  doc.layers.push(layer);
  return layer;
}

function pushLine(doc, template, el) {
  const layer = createLineLayer(el.x, el.y, el.x2 ?? el.x + (el.w || 0), el.y2 ?? el.y + (el.h || 0), {
    name: el.name || '线条',
    stroke: themeColor(template, el.color || el.stroke, '#6f8ba6'),
    strokeWidth: el.strokeWidth ?? 2,
    arrowEnd: el.arrowEnd,
    opacity: el.opacity ?? 1,
  });
  doc.layers.push(layer);
  return layer;
}

function pushRibbon(doc, template, el, content, { name } = {}) {
  const fill = themeColor(template, el.fill, '#5b9fe0');
  pushRect(doc, template, { ...el, fill, stroke: 'transparent', strokeWidth: 0, radius: el.radius ?? 6 }, { fill, stroke: 'transparent', radius: el.radius ?? 6 });
  pushText(doc, template, { ...el, color: el.color || '#ffffff', align: 'center', fontWeight: el.fontWeight ?? 800, autoHeight: false },
    content, { name: name || el.name || '标签', slotId: el.slotId });
}

function pushBracketNote(doc, template, el, content) {
  const color = themeColor(template, el.lineColor || 'noteLine', '#6f8ba6');
  const width = el.strokeWidth ?? 2;
  const x = el.x - (el.bracket ?? 16);
  pushLine(doc, template, { x, y: el.y - 6, x2: x + (el.bracketArm ?? 26), y2: el.y - 6, color: el.lineColor, strokeWidth: width, name: '备注括线' });
  pushLine(doc, template, { x, y: el.y - 6, x2: x, y2: el.y + el.h + 6, color: el.lineColor, strokeWidth: width, name: '备注括线' });
  pushLine(doc, template, { x, y: el.y + el.h + 6, x2: x + (el.bracketArm ?? 26), y2: el.y + el.h + 6, color: el.lineColor, strokeWidth: width, name: '备注括线' });
  pushText(doc, template, el, content, { name: el.name || '备注', slotId: el.slotId });
}

function placeEquip(doc, template, el, entry, { warnings, resolveIcon, slotId }) {
  const name = entryName(entry);
  if (!name) return null;
  const explicitKey = entry?.key;
  let resolved = explicitKey ? { ok: true, icon: { key: explicitKey, title: entry.title || name } } : null;
  if (!resolved && typeof resolveIcon === 'function') resolved = resolveIcon(name);
  if (!resolved?.ok) {
    const frame = pushRect(doc, template, { x: el.x, y: el.y, w: el.size, h: el.size, dashed: true }, { fill: '#ffffff', stroke: '#9fb6cc', strokeWidth: 2, radius: 12 });
    frame.role = 'icon-placeholder';
    frame.slotId = slotId;
    if (el.showLabel !== false) {
      pushText(doc, template, { x: el.x, y: el.y + el.size / 2 - 12, w: el.size, h: 30, fontSize: 15, color: 'muted', align: 'center' }, name.slice(0, 8), { name: `待补 · ${name}` });
    } else {
      pushText(doc, template, { x: el.x, y: el.y + el.size / 2 - 26, w: el.size, h: Math.round(el.size * 0.6), fontSize: Math.round(el.size * 0.42), fontWeight: 800, color: '#9fb6cc', align: 'center' }, '?', { name: `待补 · ${name}` });
    }
    warnings.push({ type: name ? 'icon_not_found' : 'icon_missing', slot: slotId, name, candidates: resolved?.candidates || [] });
    return null;
  }
  const layer = createIconLayer(String(resolved.icon.key), resolved.icon.title || name, { x: el.x, y: el.y, w: el.size, h: el.size });
  if (slotId) layer.slotId = slotId;
  doc.layers.push(layer);
  if (el.decorate !== false) decorateIcon(doc, layer, {
    priority: entry.priority,
    source: entry.source,
    borderWidth: Math.max(3, Math.round(el.size * 0.045)),
    borderInset: 3,
    badgeSize: Math.max(20, Math.round(el.size * 0.3)),
    badgeGap: Math.max(2, Math.round(el.size * 0.04)),
  });
  if (resolved.icon.placeholder) warnings.push({ type: 'placeholder_icon', slot: slotId, name: resolved.icon.title || name, key: resolved.icon.key });
  return layer;
}

const PRIORITY_MARK = { 0: '核', 1: '①', 2: '②', 3: '③', core: '核' };

function entryMeta(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const parts = [];
  if (entry.source) parts.push(String(entry.source).toUpperCase());
  if (entry.priority !== undefined && entry.priority !== null) parts.push(PRIORITY_MARK[String(entry.priority)] ?? String(entry.priority));
  if (entry.stars) parts.push(`${entry.stars}★`);
  return parts.join(' · ');
}

function entryLabel(entry) {
  return entry?.label || entry?.name || entry?.title || entry?.key || '';
}

/**
 * 渲染母版。data 支持任意嵌套对象，elements 用 data 路径取值。
 * assetIds: { "templates/assets/frost-bg.png": "<assetId>" }
 */
export function composeMasterTemplate(template, data = {}, { resolveIcon = null, assetIds = {} } = {}) {
  const source = clone(template);
  const width = source.canvas?.width || 2560;
  const height = source.canvas?.height || 1440;
  const doc = createEmptyDocument({ width, height });
  doc.background = {
    ...doc.background,
    color: themeColor(source, source.background?.color || 'sky', '#eaf5fb'),
    assetId: source.background?.image ? assetIds[source.background.image] || null : null,
    fit: source.background?.fit || 'cover',
  };
  doc.meta = { templateId: source.id, templateName: source.name, composedAt: new Date().toISOString() };

  const warnings = [];
  const slots = [];
  let index = 0;
  for (const el of source.elements || []) {
    index += 1;
    const slotId = el.slotId || `${el.kind}-${index}`;
    if (el.enabled === false) continue;
    const value = el.data ? getPath(data, el.data) : el.value;
    switch (el.kind) {
      case 'text': {
        const content = el.field ? getPath(value, el.field) ?? '' : (value ?? el.text ?? '');
        const layer = pushText(doc, source, el, content, { name: el.name, slotId: el.slotId });
        slots.push({ slotId, layerId: layer.id, type: 'text' });
        break;
      }
      case 'rect':
        pushRect(doc, source, el);
        break;
      case 'line':
        pushLine(doc, source, el);
        break;
      case 'ribbon':
        pushRibbon(doc, source, el, value ?? el.text ?? '', { name: el.name });
        break;
      case 'badge':
        pushRect(doc, source, { ...el, w: el.size, h: el.size, fill: el.fill || 'badge', stroke: 'transparent', strokeWidth: 0, radius: el.radius ?? el.size / 2 },
          { fill: themeColor(source, el.fill || 'badge', '#4a86c8'), stroke: 'transparent', radius: el.radius ?? el.size / 2 });
        pushText(doc, source, { x: el.x, y: el.y, w: el.size, h: el.size, fontSize: el.fontSize ?? Math.round(el.size * 0.52), fontWeight: 800, color: '#ffffff', align: 'center', autoHeight: false },
          value ?? el.text ?? '', { name: '编号' });
        break;
      case 'dashedRect':
        pushRect(doc, source, { ...el, fill: el.fill || 'glass', stroke: el.stroke || 'glassLine', strokeWidth: el.strokeWidth ?? 3, dashed: true },
          { fill: themeColor(source, el.fill || 'glass', '#ffffff'), stroke: themeColor(source, el.stroke || 'glassLine', '#ffffff'), strokeWidth: el.strokeWidth ?? 3, radius: el.radius ?? 18, dashed: true });
        break;
      case 'bracketNote':
        pushBracketNote(doc, source, el, value ?? el.text ?? '');
        break;
      case 'iconSlot': {
        const entry = asEntry(value);
        const layer = placeEquip(doc, source, el, entry, { warnings, resolveIcon, slotId });
        if (layer) slots.push({ slotId, layerId: layer.id, type: 'image', key: layer.iconKey });
        break;
      }
      case 'iconGrid': {
        const all = Array.isArray(value) ? value : [];
        const entries = all.slice(el.from ?? 0);
        const count = el.count ?? entries.length;
        const columns = el.columns ?? count;
        const gap = el.gap ?? 8;
        for (let item = 0; item < count; item += 1) {
          const col = item % columns;
          const row = Math.floor(item / columns);
          const layer = placeEquip(
            doc, source,
            { ...el, x: el.x + col * (el.size + gap), y: el.y + row * (el.size + gap) },
            asEntry(entries[item]),
            { warnings, resolveIcon, slotId: `${slotId}.${item + 1}` },
          );
          if (layer) slots.push({ slotId: `${slotId}.${item + 1}`, layerId: layer.id, type: 'image', key: layer.iconKey });
        }
        break;
      }
      case 'portrait': {
        const assetId = el.data ? assetIds[getPath(data, el.data)] : el.assetId;
        if (assetId) {
          const layer = createUploadedImageLayer(assetId, el.name || '角色立绘', {
            x: el.x, y: el.y, w: el.w, h: el.h, fit: el.fit || 'cover',
          });
          layer.slotId = el.slotId || 'portrait';
          doc.layers.push(layer);
          slots.push({ slotId: layer.slotId, layerId: layer.id, type: 'image' });
        } else {
          const frame = pushRect(doc, source, { ...el, fill: 'transparent', stroke: 'glassLine', strokeWidth: 2, dashed: true }, { fill: 'transparent', stroke: themeColor(source, 'glassLine', '#ffffff'), strokeWidth: 2, radius: 20, dashed: true });
          frame.role = 'portrait-placeholder';
          // 通用剪影，避免大片空白；真正的立绘通过 data.portrait 上传。
          const centerX = el.x + el.w / 2;
          const centerY = el.y + el.h / 2 - 10;
          const head = pushRect(doc, source, { x: centerX - 48, y: centerY - 138, w: 96, h: 96 },
            { fill: 'rgba(120,160,200,0.18)', stroke: 'transparent', radius: 48 });
          head.role = 'portrait-placeholder';
          const body = pushRect(doc, source, { x: centerX - 85, y: centerY - 30, w: 170, h: 150 },
            { fill: 'rgba(120,160,200,0.15)', stroke: 'transparent', radius: 70 });
          body.role = 'portrait-placeholder';
          const label = pushText(doc, source, { x: el.x, y: el.y + el.h - 82, w: el.w, h: 32, fontSize: 22, fontWeight: 700, color: 'muted', align: 'center' }, '角色立绘', { name: '立绘占位' });
          label.role = 'portrait-placeholder';
          const hint = pushText(doc, source, { x: el.x, y: el.y + el.h - 50, w: el.w, h: 24, fontSize: 15, fontWeight: 500, color: 'muted', align: 'center' }, 'data.portrait', { name: '立绘占位说明' });
          hint.role = 'portrait-placeholder';
        }
        break;
      }
      case 'equipList': {
        const entries = getPath(data, el.data);
        const list = Array.isArray(entries) ? entries : [];
        const rowH = el.rowH ?? 120;
        const iconSize = el.iconSize ?? 100;
        list.slice(0, el.count ?? list.length).forEach((entry, index) => {
          const rowY = el.y + index * rowH;
          const layer = placeEquip(doc, source, { x: el.x, y: rowY, size: iconSize, showLabel: false }, asEntry(entry), {
            warnings, resolveIcon, slotId: `${slotId}.${index + 1}`,
          });
          pushText(doc, source, { x: el.x + iconSize + 14, y: rowY + 8, w: el.w - iconSize - 14, h: 30, fontSize: el.nameFontSize ?? 22, fontWeight: 700, color: 'ink' },
            entryLabel(entry), { name: `装备名 · ${entryLabel(entry)}` });
          const meta = entryMeta(entry);
          if (meta) {
            pushText(doc, source, { x: el.x + iconSize + 14, y: rowY + 44, w: el.w - iconSize - 14, h: 24, fontSize: el.metaFontSize ?? 15, fontWeight: 600, color: 'muted' },
              meta, { name: `装备标记 · ${entryLabel(entry)}` });
          }
          if (entry?.note) {
            pushText(doc, source, { x: el.x + iconSize + 14, y: rowY + 72, w: el.w - iconSize - 14, h: 40, fontSize: 14, fontWeight: 500, color: 'muted', lineHeight: 1.4, autoHeight: true },
              entry.note, { name: `装备备注 · ${entryLabel(entry)}` });
          }
          if (layer) slots.push({ slotId: `${slotId}.${index + 1}`, layerId: layer.id, type: 'image', key: layer.iconKey });
        });
        break;
      }

      case 'equipGrid': {
        const entries = getPath(data, el.data);
        const list = Array.isArray(entries) ? entries : [];
        const columns = Math.max(1, el.columns ?? 4);
        const cellW = el.cellW ?? 300;
        const cellH = el.cellH ?? 160;
        const gapX = el.gapX ?? 10;
        const gapY = el.gapY ?? 10;
        const iconSize = el.iconSize ?? 100;
        list.slice(0, el.count ?? list.length).forEach((entry, index) => {
          const column = index % columns;
          const row = Math.floor(index / columns);
          const x = el.x + column * (cellW + gapX);
          const y = el.y + row * (cellH + gapY);
          const layer = placeEquip(doc, source, { x, y, size: iconSize, showLabel: false }, asEntry(entry), {
            warnings, resolveIcon, slotId: `${slotId}.${index + 1}`,
          });
          pushText(doc, source, { x: x - 8, y: y + iconSize + 2, w: cellW + 16, h: 26, fontSize: el.nameFontSize ?? 18, fontWeight: 700, color: 'ink', align: 'center' },
            entryLabel(entry), { name: `装备名 · ${entryLabel(entry)}` });
          const meta = entryMeta(entry);
          if (meta) {
            pushText(doc, source, { x: x - 8, y: y + iconSize + 28, w: cellW + 16, h: 22, fontSize: el.metaFontSize ?? 13, fontWeight: 600, color: 'muted', align: 'center' },
              meta, { name: `装备标记 · ${entryLabel(entry)}` });
          }
          if (entry?.note) {
            pushText(doc, source, { x: x - 8, y: y + iconSize + 50, w: cellW + 16, h: 30, fontSize: 12, fontWeight: 500, color: 'muted', align: 'center', lineHeight: 1.4 },
              entry.note, { name: `装备备注 · ${entryLabel(entry)}` });
          }
          if (layer) slots.push({ slotId: `${slotId}.${index + 1}`, layerId: layer.id, type: 'image', key: layer.iconKey });
        });
        break;
      }

      case 'chipList': {
        const entries = getPath(data, el.data);
        const list = Array.isArray(entries) ? entries : [];
        const chipW = el.chipW ?? 220;
        const chipH = el.chipH ?? 54;
        const gap = el.gap ?? 14;
        list.forEach((entry, index) => {
          const x = el.x + index * (chipW + gap);
          const content = typeof entry === 'string' ? entry : entry?.label || entry?.text || entry?.name || '';
          pushRect(doc, source, { x, y: el.y, w: chipW, h: chipH, fill: el.fill || 'glass', stroke: el.stroke || 'glassLine', strokeWidth: 2, radius: el.radius ?? 14 },
            { fill: themeColor(source, el.fill || 'glass', '#ffffff'), stroke: themeColor(source, el.stroke || 'glassLine', '#ffffff'), strokeWidth: 2, radius: el.radius ?? 14 });
          const iconSize = el.iconSize ?? 40;
          const named = typeof entry === 'object' && entry ? entry : null;
          if (named && (named.key || named.name)) {
            let resolved = named.key ? { ok: true, icon: { key: String(named.key), title: named.title || named.name || content } } : null;
            if (!resolved && typeof resolveIcon === 'function') resolved = resolveIcon(named.name);
            if (resolved?.ok) {
              const icon = createIconLayer(String(resolved.icon.key), resolved.icon.title || content, { x: x + 8, y: el.y + (chipH - iconSize) / 2, w: iconSize, h: iconSize });
              doc.layers.push(icon);
            } else {
              const frame = pushRect(doc, source, { x: x + 8, y: el.y + (chipH - iconSize) / 2, w: iconSize, h: iconSize }, { fill: '#ffffff', stroke: '#9fb6cc', strokeWidth: 2, radius: 10 });
              frame.role = 'icon-placeholder';
              pushText(doc, source, { x: x + 8, y: el.y + (chipH - 24) / 2, w: iconSize, h: 24, fontSize: 16, fontWeight: 700, color: '#9fb6cc', align: 'center' }, '?', { name: `待补 · ${content}` });
            }
            pushText(doc, source, { x: x + iconSize + 12, y: el.y + (chipH - 28) / 2, w: chipW - iconSize - 20, h: 28, fontSize: el.fontSize ?? 20, fontWeight: 700, color: 'ink', align: 'left' },
              content, { name: `角色 · ${content}` });
          } else {
            pushText(doc, source, { x, y: el.y + (chipH - 30) / 2, w: chipW, h: 30, fontSize: el.fontSize ?? 22, fontWeight: 700, color: 'ink', align: 'center' },
              content, { name: `角色 · ${content}` });
          }
        });
        break;
      }

      case 'textList': {
        const entries = getPath(data, el.data);
        const list = Array.isArray(entries) ? entries : [];
        const step = el.lineHeight ?? 38;
        const gap = el.gap ?? 6;
        list.forEach((entry, index) => {
          const content = typeof entry === 'string' ? entry : entry?.text || '';
          pushText(doc, source, { x: el.x, y: el.y + index * (step + gap), w: el.w, h: step, fontSize: el.fontSize ?? 21, fontWeight: 500, color: el.color || 'ink', lineHeight: 1.5, autoHeight: false },
            `${el.bullet ? '· ' : ''}${content}`, { name: `备注 ${index + 1}` });
        });
        break;
      }

      case 'legend': {
        const chip = el.chip ?? 15;
        const startY = el.y + (el.title ? 44 : 16);
        pushRect(doc, source, { ...el, fill: el.fill || 'glass', stroke: el.stroke || 'glassLine', strokeWidth: 2, radius: el.radius ?? 14 },
          { fill: themeColor(source, el.fill || 'glass', '#ffffff'), stroke: themeColor(source, el.stroke || 'glassLine', '#ffffff'), strokeWidth: 2, radius: el.radius ?? 14 });
        if (el.title) {
          pushText(doc, source, { x: el.x + 18, y: el.y + 10, w: el.w - 36, h: 26, fontSize: 18, fontWeight: 800, color: 'ink' }, el.title, { name: '图例标题' });
        }
        (el.priority || []).forEach((item, index) => {
          const y = startY + index * (el.rowH ?? 22);
          const box = pushRect(doc, source, { x: el.x + 18, y: y + 3, w: chip, h: chip },
            { fill: item.color || '#4a86c8', stroke: 'transparent', radius: 4 });
          box.role = 'legend-chip';
          pushText(doc, source, { x: el.x + 18 + chip + 8, y: y - 1, w: el.priorityWidth ?? 200, h: el.rowH ?? 22, fontSize: 14, fontWeight: 600, color: 'ink' },
            `${item.text} ${item.label}`, { name: `图例 · ${item.text}` });
        });
        const columnX = el.x + (el.columnSplit ?? Math.round(el.w * 0.47));
        (el.sources || []).forEach((item, index) => {
          const y = startY + index * (el.sourceRowH ?? 18);
          const box = pushRect(doc, source, { x: columnX, y: y + 2, w: chip, h: chip },
            { fill: item.color || '#4a86c8', stroke: 'transparent', radius: 4 });
          box.role = 'legend-chip';
          pushText(doc, source, { x: columnX + chip + 8, y: y - 1, w: el.x + el.w - columnX - chip - 16, h: el.sourceRowH ?? 18, fontSize: 13, fontWeight: 600, color: 'ink' },
            `${item.text} ${item.label}`, { name: `图例 · ${item.text}` });
        });
        break;
      }
      default:
        break;
    }
  }
  return { document: doc, warnings, slots };
}

export function describeMasterTemplate(template) {
  return {
    id: template.id,
    name: template.name,
    status: template.status || 'stable',
    canvas: template.canvas,
    background: template.background || null,
    counts: (template.elements || []).reduce((acc, el) => {
      acc[el.kind] = (acc[el.kind] || 0) + 1;
      return acc;
    }, {}),
    dataFields: template.dataFields || [],
    elements: (template.elements || []).map(el => ({
      kind: el.kind, name: el.name || null, slotId: el.slotId || null,
      x: el.x, y: el.y, w: el.w ?? el.size ?? null, h: el.h ?? el.size ?? null,
      data: el.data || null, text: el.text || null,
    })),
  };
}
