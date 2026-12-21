/*
 * template.js — 声明式母版：分区、槽位、默认图层、可替换插槽。
 *
 * 母版是「版式参考 / baseline」，不是写死填空题：
 * - composeDocument() 只负责生成一份可编辑的底版 document；
 * - 之后 AI / 人都可以通过 ops.js 在这份 document 上继续调整；
 * - 所有坐标、颜色、字号都来自 template JSON，改版式不需要改代码。
 */

import { createEmptyDocument, createTextLayer, createRectLayer, createLineLayer, createIconLayer } from './document.js';
import { decorateIcon, resolvePriority } from './ops.js';

const clone = value => JSON.parse(JSON.stringify(value));

export function themeColor(template, token, fallback = '#1d2433') {
  const colors = template?.theme?.colors || {};
  if (typeof token !== 'string') return fallback;
  if (token.startsWith('#')) return token;
  return colors[token] || fallback;
}

function text(doc, template, spec, value, { name, slotId, autoHeight = false, defaultText = '' } = {}) {
  const content = String(value ?? spec.default ?? defaultText ?? '');
  const layer = createTextLayer(content, {
    name: name || spec.name || '文字',
    x: spec.x, y: spec.y, w: spec.w, h: spec.h,
    fontSize: spec.fontSize ?? 28,
    fontWeight: spec.fontWeight ?? 600,
    color: themeColor(template, spec.color, '#1d2433'),
    textAlign: spec.align || 'left',
    lineHeight: spec.lineHeight ?? 1.3,
    fontFamily: template?.theme?.fontFamily,
  });
  layer.autoHeight = autoHeight;
  if (slotId) layer.slotId = slotId;
  doc.layers.push(layer);
  return layer;
}

function rect(doc, template, spec, { name, slotId, fill, stroke, radius = 20, strokeWidth = 2 } = {}) {
  const box = Array.isArray(spec) ? { x: spec[0], y: spec[1], w: spec[2], h: spec[3] } : spec;
  spec = box;
  const layer = createRectLayer({
    name: name || '色块',
    x: spec.x, y: spec.y, w: spec.w, h: spec.h,
    fill: fill ?? themeColor(template, spec.fill, '#fffdf8'),
    stroke: stroke ?? themeColor(template, spec.stroke, '#d9d5cc'),
    strokeWidth: spec.strokeWidth ?? strokeWidth,
    radius: spec.radius ?? radius,
  });
  if (slotId) layer.slotId = slotId;
  doc.layers.push(layer);
  return layer;
}

function line(doc, template, spec, { name } = {}) {
  const layer = createLineLayer(spec.x, spec.y, spec.x + spec.w, spec.y + (spec.h || 0), {
    stroke: themeColor(template, spec.color, '#d9d5cc'),
    strokeWidth: spec.strokeWidth ?? 2,
    name: name || '分隔线',
  });
  doc.layers.push(layer);
  return layer;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function iconEntryName(entry) {
  if (typeof entry === 'string') return entry;
  return entry?.name || entry?.title || entry?.key || '';
}

function priorityOf(entry) {
  return typeof entry === 'object' && entry ? entry.priority : undefined;
}

function sourceOf(entry) {
  return typeof entry === 'object' && entry ? entry.source : undefined;
}

/* ---------- section renderers ---------- */

function renderHeader(doc, template, section, data) {
  if (section.accent) {
    rect(doc, template, section.accent, { name: '标题色条', fill: themeColor(template, section.accent.color, '#3157d5'), stroke: 'transparent', strokeWidth: 0, radius: section.accent.radius ?? 7 });
  }
  for (const [key, spec] of Object.entries(section.texts || {})) {
    text(doc, template, spec, data[key], {
      name: spec.name || `标题 / ${key}`,
      slotId: `header.${key}`,
      defaultText: spec.default || (key === 'title' ? '攻略标题' : ''),
    });
  }
}

function renderWarning(doc, template, section, data) {
  if (!data.warning && !section.always) return;
  rect(doc, template, section.rect, { name: '警告框', fill: themeColor(template, 'warnBg'), stroke: themeColor(template, 'warnLine'), radius: section.radius ?? 18 });
  if (section.badge) {
    rect(doc, template, section.badge, { name: '警告标签', fill: themeColor(template, 'warnLine'), stroke: themeColor(template, 'warnLine'), strokeWidth: 0, radius: 10 });
    text(doc, template, { ...section.badge, color: '#ffffff' }, section.badge.text || '注意', { name: '警告标签文字', defaultText: '注意', slotId: 'warning.badge' });
  }
  text(doc, template, section.text, data.warning, {
    name: '警告文字', slotId: 'warning.text', autoHeight: true, defaultText: '注意事项',
  });
}

function cardGridOrigin(section, index) {
  const items = section.items || {};
  const card = items.card || {};
  const columns = Math.max(1, items.columns || 1);
  const col = index % columns;
  const row = Math.floor(index / columns);
  const gap = Array.isArray(items.gap) ? items.gap : [items.gap ?? 24, items.gap ?? 24].slice(0, 2);
  const gapX = items.gapX ?? gap[0];
  const gapY = items.gapY ?? gap[1] ?? gapX;
  const baseX = card.x ?? section.rect[0];
  const baseY = card.y ?? section.rect[1];
  return {
    x: baseX + col * ((card.w || 400) + gapX),
    y: baseY + row * ((card.h || 300) + gapY),
    w: card.w || 400,
    h: card.h || 300,
  };
}

function placeIcon(doc, template, { entry, x, y, size, sectionId, slotId, warnings, resolveIcon }) {
  const name = iconEntryName(entry);
  const priority = priorityOf(entry);
  const source = sourceOf(entry);
  const explicitKey = typeof entry === 'object' ? entry?.key : undefined;
  let resolved = null;
  if (explicitKey) resolved = { ok: true, icon: { key: explicitKey, title: entry.title || name } };
  else if (name && typeof resolveIcon === 'function') resolved = resolveIcon(name);

  if (!resolved?.ok) {
    const placeholder = rect(doc, template, { x, y, w: size, h: size }, { name: `待补图标 · ${name || '空'}`, fill: '#f7f5f0', stroke: '#c9c4ba', radius: 16 });
    placeholder.role = 'icon-placeholder';
    if (slotId) placeholder.slotId = `${slotId}.frame`;
    text(doc, template, { x, y: y + size / 2 - 26, w: size, h: 52, fontSize: Math.max(16, Math.round(size * 0.13)), fontWeight: 600, color: 'muted', align: 'center' },
      name || '待补', { name: `待补文字 · ${name || '空'}`, autoHeight: false, slotId: `${slotId}.label` });
    warnings.push({
      type: name ? 'icon_not_found' : 'icon_missing',
      section: sectionId,
      slot: slotId,
      name: name || '',
      candidates: resolved?.candidates || [],
    });
    return null;
  }

  const layer = createIconLayer(String(resolved.icon.key), resolved.icon.title || name, { x, y, w: size, h: size });
  layer.slotId = slotId;
  doc.layers.push(layer);
  if (resolved.icon.placeholder) {
    warnings.push({ type: 'placeholder_icon', section: sectionId, slot: slotId, name: resolved.icon.title || name, key: resolved.icon.key });
  }
  const decoration = decorateIcon(doc, layer, { priority, source });
  for (const id of decoration) {
    const item = doc.layers.find(candidate => candidate.id === id);
    if (item) item.slotId = `${slotId}.deco`;
  }
  return layer;
}

function renderGrid(doc, template, section, data) {
  const heading = section.heading || {};
  const number = section.number ? `${section.number} ` : '';
  const label = `${number}${section.label || ''}`.trim();
  if (heading.x !== undefined) {
    text(doc, template, heading, label, { name: `${section.label || '分区'} / 标题`, slotId: `${section.id}.heading` });
  }
  if (section.divider) line(doc, template, section.divider, { name: '分区标题分隔线' });

  const items = section.items || {};
  const entries = asArray(data[items.data || section.id]);
  const count = items.count ?? entries.length;
  for (let index = 0; index < count; index += 1) {
    const entry = entries[index] || {};
    const origin = cardGridOrigin(section, index);
    const cardSpec = { x: origin.x, y: origin.y, w: origin.w, h: origin.h };
    rect(doc, template, cardSpec, { name: `${section.label || '卡片'} ${index + 1}`, slotId: `${section.id}.${index + 1}.card` });

    if (items.index) {
      const badge = items.index;
      const badgeSpec = { ...badge, x: origin.x + (badge.x ?? 20), y: origin.y + (badge.y ?? 18) };
      rect(doc, template, badgeSpec, { name: '编号底色', fill: themeColor(template, 'accent'), stroke: themeColor(template, 'accent'), strokeWidth: 0, radius: badge.size ? badge.size / 2 : 26 });
      text(doc, template, badgeSpec, entry.index || String.fromCodePoint(0x2460 + index), {
        name: `编号 ${index + 1}`, slotId: `${section.id}.${index + 1}.index`, defaultText: String.fromCodePoint(0x2460 + index),
      });
    }

    const titleSpec = items.title || {};
    text(doc, template, { ...titleSpec, x: origin.x + (titleSpec.x ?? 24), y: origin.y + (titleSpec.y ?? 24) },
      entry.title || entry.name || '', { name: `${section.label || '卡片'} ${index + 1} / 标题`, slotId: `${section.id}.${index + 1}.title`, defaultText: '待填写' });

    const iconSpec = items.icons || {};
    const iconCount = iconSpec.count ?? asArray(entry.icons).length;
    for (let iconIndex = 0; iconIndex < iconCount; iconIndex += 1) {
      const size = iconSpec.size ?? 132;
      const gap = iconSpec.gap ?? 16;
      placeIcon(doc, template, {
        entry: asArray(entry.icons)[iconIndex],
        x: origin.x + (iconSpec.x ?? 24) + iconIndex * (size + gap),
        y: origin.y + (iconSpec.y ?? 88),
        size,
        sectionId: section.id,
        slotId: `${section.id}.${index + 1}.icon-${iconIndex + 1}`,
        warnings: section.__warnings,
        resolveIcon: section.__resolveIcon,
      });
    }

    const noteSpec = items.note || {};
    if (noteSpec.y !== undefined) {
      text(doc, template, { ...noteSpec, x: origin.x + (noteSpec.x ?? 24), y: origin.y + noteSpec.y },
        entry.note || '', { name: `${section.label || '卡片'} ${index + 1} / 说明`, slotId: `${section.id}.${index + 1}.note`, autoHeight: true });
    }
  }
}

function renderList(doc, template, section, data) {
  rect(doc, template, section.rect, { name: section.label || '列表卡片', slotId: `${section.id}.card` });
  if (section.heading) text(doc, template, section.heading, section.label, { name: `${section.label} / 标题`, slotId: `${section.id}.heading` });
  const items = section.items || {};
  const entries = asArray(data[items.data || section.id]).slice(0, items.max || 99);
  const x = items.x ?? section.rect[0] + 30;
  const w = items.w ?? section.rect[2] - 60;
  const fontSize = items.fontSize ?? 22;
  let y = items.y ?? section.rect[1] + 90;
  for (const [index, entry] of entries.entries()) {
    const content = typeof entry === 'string' ? entry : entry?.text || '';
    const layer = text(doc, template, { ...items, x, y, w, h: items.lineHeight || 38, fontSize, fontWeight: 500, color: 'ink', lineHeight: 1.5 },
      `${items.bullet === false ? '' : '· '}${content}`, { name: `${section.label} ${index + 1}`, slotId: `${section.id}.item-${index + 1}` });
    layer.lineHeight = 1.5;
    y += items.lineHeight || Math.max(36, fontSize * 1.5);
    y += items.gap ?? 10;
  }
}

function renderFooter(doc, template, section, data) {
  if (section.divider) line(doc, template, section.divider, { name: '页脚分隔线' });
  text(doc, template, section.left, data.footer || section.left?.default || '内容由社团成员维护；以大活动实装为准。', { name: '页脚说明', slotId: 'footer.note' });
  text(doc, template, section.right, data.pageNumber || section.right?.default || '01', { name: '页码', slotId: 'footer.page' });
}

const RENDERERS = {
  header: renderHeader,
  warning: renderWarning,
  grid: renderGrid,
  list: renderList,
  note: renderList,
  footer: renderFooter,
};

/**
 * 用母版 + 结构化数据生成一份可编辑 document。
 * @returns {{document: object, warnings: Array, slots: Array}}
 */
export function composeDocument(template, data = {}, { resolveIcon = null } = {}) {
  const source = clone(template);
  const width = source.canvas?.width || 2560;
  const height = source.canvas?.height || 1440;
  const doc = createEmptyDocument({ width, height });
  doc.background = { ...doc.background, color: themeColor(source, source.theme?.background || 'paper', '#f4f1ea') };
  doc.meta = { templateId: source.id, templateName: source.name, composedAt: new Date().toISOString() };

  const warnings = [];
  const slots = [];
  for (const section of asArray(source.sections)) {
    const renderer = RENDERERS[section.kind];
    if (!renderer) continue;
    section.__warnings = warnings;
    section.__resolveIcon = resolveIcon;
    renderer(doc, source, section, data);
    for (const layer of doc.layers.filter(item => item.slotId?.startsWith(`${section.id}.`))) {
      slots.push({ slotId: layer.slotId, layerId: layer.id, type: layer.type, name: layer.name });
    }
  }
  return { document: doc, warnings, slots };
}

/** 给 AI 阅读的母版摘要：分区、槽位、可用数据字段。 */
export function describeTemplate(template) {
  return {
    id: template.id,
    name: template.name,
    status: template.status || 'stable',
    canvas: template.canvas,
    dataFields: template.dataFields || [],
    sections: asArray(template.sections).map(section => ({
      id: section.id,
      label: section.label,
      kind: section.kind,
      rect: section.rect || null,
      data: section.items?.data || null,
      itemCount: section.items?.count ?? null,
      columns: section.items?.columns ?? 1,
      iconSize: section.items?.icons?.size ?? null,
      slots: section.kind === 'grid'
        ? Array.from({ length: section.items?.count ?? 0 }, (_, index) => `${section.id}.${index + 1}`)
        : [section.id],
    })),
  };
}

export function priorityLabel(value) {
  return resolvePriority(value)?.label || value;
}
