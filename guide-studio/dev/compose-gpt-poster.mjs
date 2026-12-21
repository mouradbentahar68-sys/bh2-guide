#!/usr/bin/env node
/*
 * 按 GPT 海报（1086×1448）用可编辑图层重排水瓶配装表。
 * 背景只用干净底图（背景+立绘，无文字图标），卡片/缎带/图标/文字全部是图层。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sectionTitle } from '../web/assets/decor-components.js';
import { syncBoundLayers } from '../web/assets/ops.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.GUIDE_URL || `http://127.0.0.1:${process.env.PORT || 4281}`;
const API_PREFIX = '/functions/v1/app';
const W = 1086;
const H = 1448;
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
const SMILEY = '"Smiley Sans","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
const KUAILE = '"ZCOOL KuaiLe","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';

const DATA_PATH = path.resolve(HERE, '../data/examples/shuiping-gpt.json');
const DECOR_DIR = path.resolve(HERE, '../web/assets/decor');
const DECOR_INDEX = JSON.parse(fs.readFileSync(path.join(DECOR_DIR, 'decor-index.json'), 'utf8')).items;
const TAGS = JSON.parse(fs.readFileSync(path.resolve(HERE, '../data/tags.json'), 'utf8')).tags;
const ABBREVIATIONS = JSON.parse(fs.readFileSync(path.resolve(HERE, '../data/equipment-abbreviations.json'), 'utf8')).items;
const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const BG_PATH = path.resolve(HERE, '..', data.backgroundFile || 'data/backgrounds/shuiping-gpt-bg-v3.jpg');
const COMPOSE_STATE_PATH = path.resolve(HERE, '../data/.compose-gpt-water.json');

async function api(pathname, { method = 'GET', body, headers = {} } = {}) {
  const url = pathname.startsWith('/api/') ? `${BASE}${API_PREFIX}${pathname}` : `${BASE}${pathname}`;
  const response = await fetch(url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
  if (!response.ok) {
    console.error('API_ERROR', JSON.stringify(payload));
    throw new Error(payload.message || payload.error || `HTTP ${response.status}`);
  }
  return payload;
}

async function uploadFile(guideId, filePath) {
  const bytes = fs.readFileSync(filePath);
  const intent = await api(`/api/admin/guides/${guideId}/assets`, {
    method: 'POST',
    body: { filename: path.basename(filePath), size: bytes.length, contentType: 'image/png' },
  });
  const uploadUrl = String(intent.signedUrl || '').startsWith('http') ? intent.signedUrl : `${BASE}${intent.signedUrl}`;
  const response = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: bytes });
  if (!response.ok) throw new Error(`背景上传失败 HTTP ${response.status}`);
  const completed = await api(`/api/admin/assets/${intent.asset.id}/complete`, { method: 'POST', body: {} });
  return completed.asset.id;
}

const id = () => crypto.randomUUID();

function text(value, { x, y, w, h, size = 18, weight = 700, color = '#0b2b4f', align = 'left', lineHeight = 1.2, skewX = 0, name = '文字', fontFamily = FONT, valign } = {}) {
  return {
    id: id(), type: 'text', name, x, y, w, h, rotation: 0, skewX,
    opacity: 1, visible: true, locked: false, text: String(value),
    fontSize: size, color, fontWeight: weight, textAlign: align, lineHeight, fontFamily,
    ...(valign ? { valign } : {}),
  };
}

function rect({ x, y, w, h, fill = '#ffffff', stroke = 'transparent', strokeWidth = 0, radius = 0, skewX = 0, opacity = 1, name = '色块' }) {
  return {
    id: id(), type: 'rect', name, x, y, w, h, rotation: 0, skewX,
    opacity, visible: true, locked: false, fill, stroke, strokeWidth, radius,
  };
}

function decorImage(key, { x, y, w, h, fit = 'fill', opacity = 1, name = '装饰', rotation = 0 }) {
  const item = DECOR_INDEX.find(entry => entry.key === key);
  if (!item) throw new Error(`缺少装饰素材：${key}`);
  return {
    id: id(), type: 'image', name, x, y, w, h, rotation,
    opacity, visible: true, locked: false, assetId: `pending:${key}`, fit,
  };
}

function icon(key, { x, y, size, name = '装备图标' }) {
  return {
    id: id(), type: 'image', name, x, y, w: size, h: size, rotation: 0,
    opacity: 1, visible: true, locked: false, iconKey: String(key), fit: 'contain',
  };
}

const layers = [];
const add = layer => (layers.push(layer), layer);

const TAG_BY_SOURCE = { B: 'tag-limited', C: 'tag-expired', D: 'tag-gongming', G: 'tag-mahou' };
const PRIORITY_COLOR = { 0: '#c9a14a', 1: '#d95f6a', 2: '#d68a3e', 3: '#5f7fce', '核': '#c9a14a' };
const priorityColor = value => PRIORITY_COLOR[value] || '#3f7fbe';

function panel(x, y, w, h, { name = '面板', fill = 'rgba(255,255,255,.26)', gold = false, radius = 14 } = {}) {
  add(rect({
    x, y, w, h, fill,
    stroke: gold ? '#d8b15a' : 'transparent',
    strokeWidth: gold ? 2 : 0,
    radius,
    name,
  }));
}

function containerPanel(x, y, w, h, { name = '容器', fill = 'rgba(255,255,255,.22)', gold = false, radius = 14, container }) {
  const layer = rect({
    x, y, w, h, fill,
    stroke: gold ? '#d8b15a' : 'transparent',
    strokeWidth: gold ? 2 : 0,
    radius,
    name,
  });
  layer.role = 'container';
  layer.container = { ...container };
  add(layer);
  return layer;
}

function ribbon(style, x, y, w, h, label, { fs = 28, color = '#ffffff', dy = 0, dx = 0 } = {}) {
  const asset = suffix => {
    const item = DECOR_INDEX.find(entry => entry.key === `${style}-${suffix}`);
    if (!item) throw new Error(`缺少缎带素材：${style}-${suffix}`);
    return { assetId: `pending:${item.key}`, width: item.w, height: item.h, bandTop: item.bandTop, bandHeight: item.bandHeight };
  };
  const layers = sectionTitle({
    assets: { left: asset('left'), mid: asset('mid'), right: asset('right') },
    x, y, w, h, text: label, fontSize: fs, textColor: color, textOffsetY: dy, textOffsetX: dx,
  });
  layers.forEach(add);
}

function bindChild(layer, host, role, bind) {
  layer.bindTo = host.id;
  layer.role = role;
  layer.bind = bind;
  layer.locked = true;
  return layer;
}

function tagKeys(item) {
  if (Array.isArray(item.tags)) return [...new Set(item.tags.filter(Boolean))];
  return [item.tag || TAG_BY_SOURCE[item.source]].filter(Boolean);
}

function tagBadges(item, host, size) {
  const keys = tagKeys(item);
  let leftSlot = 0;
  let rightSlot = 0;
  const layers = [];
  for (const key of keys) {
    const tagSize = 30;
    const tagDef = TAGS.find(tag => tag.key === key);
    const side = tagDef?.placement === 'left' ? 'left' : 'right';
    const slot = side === 'left' ? leftSlot++ : rightSlot++;
    const layer = icon(key, {
      x: host.x + (side === 'left' ? -tagSize / 2 : host.w - tagSize / 2),
      y: host.y - tagSize / 2 + slot * tagSize,
      size: tagSize,
      name: tagDef?.name ? `条件标签·${tagDef.name}` : '条件标签',
    });
    bindChild(layer, host, 'tag', { mode: 'tag', side, slot });
    layers.push(layer);
  }
  return layers;
}

function equipment(item, { x, y, size = 78, nameW = 126, nameFs = 16, container = null, slot = null, nameDx = 0 }) {
  const displayLabel = ABBREVIATIONS[String(item.key)]?.short || item.label || item.name || '装备';
  const host = icon(item.key, { x, y, size, name: displayLabel });
  host.role = container ? 'slot-item' : 'equipment';
  if (container && Number.isFinite(slot)) {
    host.bindTo = container.id;
    host.bind = { slot };
  }
  host.equipment = {
    key: String(item.key),
    label: displayLabel,
    source: item.source || '',
    priority: item.priority ?? '',
    tags: tagKeys(item),
  };
  add(host);

  const hasPriority = item.priority !== undefined && item.priority !== null && item.priority !== '';
  let border;
  if (item.priority === '核') {
    border = {
      id: id(), type: 'image', name: '绝对核心彩虹框',
      x: x - 7, y: y - 7, w: size + 14, h: size + 14, rotation: 0,
      opacity: 1, visible: true, locked: false, iconKey: 'priority-rainbow', fit: 'fill',
    };
    border = bindChild(border, host, 'border', { inset: 7 });
  } else {
    border = rect({
      x: x - 4, y: y - 4, w: size + 8, h: size + 8,
      fill: 'rgba(255,255,255,0)',
      stroke: hasPriority ? priorityColor(item.priority) : '#5f7fce',
      strokeWidth: 5,
      radius: 16,
      name: hasPriority ? '优先级边框' : '图标边框',
    });
    border = bindChild(border, host, 'border', { inset: 4 });
  }
  add(border);

  const tags = tagBadges(item, host, size);
  tags.forEach(add);

  const name = text(displayLabel, {
    x: x - (nameW - size) / 2 + nameDx, y: y + size + 5, w: nameW, h: 38,
    size: nameFs, weight: 800, color: '#0a2850', align: 'center', lineHeight: 1.15, fontFamily: KUAILE, name: '装备名称',
  });
  bindChild(name, host, 'name', { mode: 'name', gap: 5, dx: nameDx });
  add(name);
}


function character(item, { x, y, size = 54, nameW = 72, container = null, slot = null }) {
  const label = item.label || item.name || '角色';
  const host = icon(item.key, { x, y, size, name: label });
  host.role = container ? 'slot-item' : 'character';
  if (container && Number.isFinite(slot)) {
    host.bindTo = container.id;
    host.bind = { slot };
  }
  // 角色头像是圆角正方形，底也必须是圆角正方形，不是圆形
  const base = rect({ x: x - 3, y: y - 3, w: size + 6, h: size + 6, fill: '#ffffff', stroke: '#5f7fce', strokeWidth: 5, radius: 12, name: '角色底' });
  bindChild(base, host, 'border', { inset: 3 });
  const name = text(label, { x: x - 8, y: y + size + 3, w: nameW, h: 24, size: 16, weight: 800, color: '#0a2850', align: 'center', fontFamily: SMILEY, name: '角色名' });
  bindChild(name, host, 'name', { mode: 'name', gap: 3 });
  add(base);
  add(host);
  add(name);
}

// ---------- 背景 / 官方立绘 ----------
// 背景 assetId 在保存前注入。
// 每个体系只换 spiritKey；社团看板娘改为可选配置（data.mascotKey 或环境变量 GUILD_MASCOT_KEY）。
const spiritKey = data.spiritKey || 'aquarius';
add({
  id: crypto.randomUUID(), type: 'image', name: `星灵立绘-${spiritKey}`,
  x: 0, y: 140, w: 470, h: 568, rotation: 0,
  opacity: 1, visible: true, locked: false, iconKey: `spirit-${spiritKey}`, fit: 'contain',
});
const mascotKey = data.mascotKey || process.env.GUILD_MASCOT_KEY || '';
if (mascotKey) {
  add({
    id: crypto.randomUUID(), type: 'image', name: data.mascotName || '社团看板娘',
    x: 870, y: 1030, w: 200, h: 200, rotation: 0,
    opacity: 1, visible: true, locked: false, iconKey: mascotKey, fit: 'contain',
  });
}

// ---------- 页头 ----------
add(decorImage('corner-frame-right', { x: 920, y: 0, w: 160, h: 98, opacity: .6, name: '右上角花' }));
add(rect({ x: 938, y: 22, w: 114, h: 40, fill: '#09233f', stroke: 'transparent', strokeWidth: 0, radius: 2, skewX: -14, name: '版本带' }));
add(text(data.version || 'Ver 13.5', { x: 950, y: 30, w: 92, h: 24, size: 18, weight: 800, color: '#ffffff', align: 'center', name: '版本号' }));
add(text(data.title || '空想星灵·水瓶', { x: 46, y: 28, w: 680, h: 116, size: 84, weight: 900, color: '#0a2850', fontFamily: KUAILE, valign: 'middle', name: '主标题' }));
add(decorImage('bullet-star', { x: 612, y: 50, w: 28, h: 28, opacity: .95, name: '标题星' }));

// ---------- 图例（右上角，只列图中实际用到的条件标签） ----------
const allEquipItems = [
  ...data.core.items,
  ...data.columns.flatMap(column => column.items),
  ...data.badges,
  ...(data.special || []),
];
const usedTagKeys = new Set(allEquipItems.flatMap(tagKeys).filter(Boolean));
const LEGEND_TAGS = TAGS.filter(tag => usedTagKeys.has(tag.key));
const usedPriorities = new Set(allEquipItems.map(item => item.priority).filter(value => value !== undefined && value !== null && value !== ''));
const LEGEND_PRIORITIES = [
  { key: '核', label: '绝对核心' },
  { key: 1, label: '核心' },
  { key: 2, label: '重要' },
  { key: 3, label: '可选' },
].filter(entry => usedPriorities.has(entry.key));
add(rect({ x: 675, y: 64, w: 390, h: 120, fill: 'rgba(255,255,255,.40)', stroke: 'transparent', strokeWidth: 0, radius: 10, name: '条件图例底' }));
add(text('图例', { x: 690, y: 68, w: 60, h: 16, size: 10, weight: 800, color: '#24558f', name: '图例标题' }));
const legendColumns = LEGEND_TAGS.length > 4 ? 3 : 2;
const legendColWidth = legendColumns === 3 ? 124 : 192;
const legendTextWidth = legendColumns === 3 ? 82 : 150;
const legendFontSize = legendColumns === 3 ? 8.5 : 9.5;
LEGEND_TAGS.forEach((tag, i) => {
  const col = i % legendColumns;
  const row = Math.floor(i / legendColumns);
  const x = 690 + col * legendColWidth;
  const y = 88 + row * 36;
  add(icon(tag.key, { x, y, size: 30, name: `图例-${tag.name}` }));
  add(text(tag.name, { x: x + 34, y: y + 5, w: legendTextWidth, h: 18, size: legendFontSize, weight: 600, color: '#12365e', name: `图例文字-${tag.name}` }));
});
add(rect({ x: 675, y: 190, w: 390, h: 58, fill: 'rgba(255,255,255,.40)', stroke: 'transparent', strokeWidth: 0, radius: 10, name: '优先级图例底' }));
add(text('优先级', { x: 690, y: 194, w: 70, h: 16, size: 10, weight: 800, color: '#24558f', name: '优先级图例标题' }));
LEGEND_PRIORITIES.forEach((entry, i) => {
  const x = 690 + i * 94;
  const y = 216;
  if (entry.key === '核') {
    add({ id: id(), type: 'image', name: '优先级色块-绝对核心', x, y, w: 18, h: 18, rotation: 0, opacity: 1, visible: true, locked: false, iconKey: 'priority-rainbow-swatch', fit: 'contain' });
  } else {
    add(rect({ x, y, w: 17, h: 17, fill: 'transparent', stroke: priorityColor(entry.key), strokeWidth: 4, radius: 5, name: `优先级色块-${entry.label}` }));
  }
  add(text(entry.label, { x: x + 22, y: y + 1, w: 70, h: 16, size: 9, weight: 600, color: '#12365e', name: `优先级文字-${entry.label}` }));
});

// ---------- 常用组合 ----------
ribbon('ribbon-navy-main', 360, 196, 300, 56, '常用组合', { fs: 26 });
// 衣
const clothesBox = containerPanel(360, 250, 300, 380, {
  name: '衣容器', fill: 'rgba(255,255,255,.22)',
  container: { cols: 2, rows: 3, slotW: 74, slotH: 110, gapX: 46, gapY: 0, padX: 40, padY: 62, itemSize: 74, itemOffsetY: 0 },
});
ribbon('ribbon-white-gold', 360, 248, 300, 48, '衣', { fs: 21, color: '#0a2850' });
[data.columns[0].items[0], data.columns[0].items[1]].forEach((item, i) => equipment(item, { x: 400 + i * 120, y: 312, size: 74, nameW: 120, nameFs: 17, container: clothesBox, slot: i }));
[data.columns[0].items[2], data.columns[0].items[3]].forEach((item, i) => equipment(item, { x: 400 + i * 120, y: i === 1 ? 420 : 422, size: 74, nameW: 120, nameFs: 17, container: clothesBox, slot: 2 + i }));
equipment(data.columns[0].items[4], { x: 400, y: 532, size: 74, nameW: 120, nameFs: 17, container: clothesBox, slot: 4 });

// 主C
const mainBox = containerPanel(675, 250, 165, 380, {
  name: '主C容器', fill: 'rgba(255,255,255,.22)',
  container: { cols: 1, rows: 3, slotW: 74, slotH: 110, gapX: 0, gapY: 0, padX: 40, padY: 62, itemSize: 74, itemOffsetY: 0 },
});
ribbon('ribbon-white-gold', 675, 248, 165, 48, '主C', { fs: 19, color: '#0a2850' });
data.columns[1].items.forEach((item, i) => equipment(item, { x: 715, y: 312 + i * 110, size: 74, nameW: 145, nameFs: 17, container: mainBox, slot: i }));

// 辅助
const assistBox = containerPanel(855, 250, 195, 380, {
  name: '辅助容器', fill: 'rgba(255,255,255,.22)',
  container: { cols: 2, rows: 3, slotW: 70, slotH: 110, gapX: 26, gapY: 0, padX: 20, padY: 62, itemSize: 70, itemOffsetY: 0 },
});
ribbon('ribbon-white-gold', 855, 248, 195, 48, '辅助', { fs: 19, color: '#0a2850' });
[data.columns[2].items[0], data.columns[2].items[1]].forEach((item, i) => equipment(item, { x: 875 + i * 96, y: 312, size: 70, nameW: 94, nameFs: 16, container: assistBox, slot: i }));
[data.columns[2].items[2], data.columns[2].items[3]].forEach((item, i) => equipment(item, { x: 875 + i * 96, y: 422, size: 70, nameW: 94, nameFs: 16, container: assistBox, slot: 2 + i }));
[data.columns[2].items[4], data.columns[2].items[5]].forEach((item, i) => equipment(item, { x: 875 + i * 96, y: 532, size: 70, nameW: 94, nameFs: 16, container: assistBox, slot: 4 + i }));

// ---------- 绝对核心 ----------
add(decorImage('core-navy-crown', { x: 62, y: 640, w: 360, h: 128, name: '绝对核心铭牌' }));
const corePlate = DECOR_INDEX.find(entry => entry.key === 'core-navy-crown') || {};
const coreBandTop = Number.isFinite(corePlate.bandTop) ? corePlate.bandTop : 0;
const coreBandHeight = Number.isFinite(corePlate.bandHeight) ? corePlate.bandHeight : 1;
add(text('绝对核心', {
  x: 79, y: 640 + coreBandTop * 128, w: 300, h: coreBandHeight * 128,
  size: 26, weight: 900, color: '#ffffff', align: 'center', fontFamily: KUAILE, valign: 'middle', name: '绝对核心标题',
}));
const coreBox = containerPanel(65, 772, 355, 198, {
  name: '核心容器', gold: true, fill: 'rgba(255,255,255,.34)',
  container: { cols: 2, rows: 1, slotW: 100, slotH: 100, gapX: 45, gapY: 0, padX: 55, padY: 28, itemSize: 100, itemOffsetY: 0 },
});
data.core.items.forEach((item, i) => equipment(item, { x: 120 + i * 145, y: 800, size: 100, nameW: 150, nameFs: 18, container: coreBox, slot: i }));

// ---------- 徽章 ----------
ribbon('ribbon-navy-main', 455, 658, 220, 52, '徽章', { fs: 21 });
const badgeBox = containerPanel(450, 720, 600, 125, {
  name: '徽章容器', fill: 'rgba(255,255,255,.18)',
  container: { cols: 7, rows: 1, slotW: 62, slotH: 100, gapX: 24, gapY: 0, padX: 16, padY: 16, itemSize: 62, itemOffsetY: 0 },
});
data.badges.forEach((item, i) => equipment(item, { x: 466 + i * 86, y: 736, size: 62, nameW: 76, nameFs: 15, container: badgeBox, slot: i }));
if (data.special?.[0]) {
  equipment(data.special[0], { x: 982, y: 736, size: 62, nameW: 76, nameFs: 15, container: badgeBox, slot: 6 });
}

// ---------- 使魔 ----------
ribbon('ribbon-white-gold', 455, 846, 175, 48, '使魔', { fs: 19, color: '#0a2850' });
const familiarBox = containerPanel(450, 900, 308, 142, {
  name: '使魔容器', fill: 'rgba(255,255,255,.20)',
  container: { cols: 3, rows: 1, slotW: 58, slotH: 100, gapX: 24, gapY: 0, padX: 16, padY: 12, itemSize: 58, itemOffsetY: 0 },
});
data.familiars.forEach((item, i) => equipment(item, { x: 493 + i * 82, y: 912, size: 58, nameW: 78, nameFs: 14, container: familiarBox, slot: i }));
const bind = data.familiars.find(item => item.bindKey);
if (bind) {
  // 开关在容器外，但按普通装备布局：图标 + 边框 + 标签 + 名称；箭头/“绑定”跟开关绑定。
  const switchHost = icon(bind.bindKey, { x: 730, y: 975, size: 58, name: '内心的开关' });
  switchHost.role = 'binding';
  add(switchHost);
  const switchBorder = rect({
    x: 726, y: 971, w: 66, h: 66,
    fill: 'rgba(255,255,255,0)', stroke: '#5f7fce', strokeWidth: 5, radius: 16, name: '图标边框',
  });
  bindChild(switchBorder, switchHost, 'border', { inset: 4 });
  add(switchBorder);
  const switchTag = icon('tag-expired', { x: 773, y: 960, size: 30, name: '绝版联动标签' });
  bindChild(switchTag, switchHost, 'decor', { mode: 'offset', dx: 43, dy: -15 });
  add(switchTag);
  const switchName = text('内心的开关', {
    x: 723, y: 1038, w: 72, h: 28,
    size: 14, weight: 800, color: '#0a2850', align: 'center', lineHeight: 1.15, fontFamily: KUAILE, name: '装备名称',
  });
  bindChild(switchName, switchHost, 'name', { mode: 'name', gap: 5 });
  add(switchName);
  const arrow = {
    id: id(), type: 'image', name: '绑定箭头',
    x: 708, y: 924, w: 60, h: 50, rotation: 0, opacity: 1, visible: true, locked: false,
    iconKey: 'familiar-binding-arrow', fit: 'fill',
  };
  bindChild(arrow, switchHost, 'decor', { mode: 'offset', dx: -22, dy: -51 });
  add(arrow);
  const switchLabel = text('绑定', { x: 748, y: 951, w: 20, h: 14, size: 8, weight: 700, color: '#24558f', align: 'center', name: '绑定说明' });
  bindChild(switchLabel, switchHost, 'decor', { mode: 'offset', dx: 18, dy: -24 });
  add(switchLabel);
}

// ---------- 角色 ----------
ribbon('ribbon-white-gold', 804, 846, 175, 48, '角色', { fs: 19, color: '#0a2850' });
const roleBox = containerPanel(804, 900, 280, 118, {
  name: '角色容器', fill: 'rgba(255,255,255,.20)',
  container: { cols: 4, rows: 1, slotW: 54, slotH: 80, gapX: 18, gapY: 0, padX: 10, padY: 12, itemSize: 54, itemOffsetY: 0 },
});
data.characters.forEach((item, i) => character(item, { x: 809 + i * 72, y: 912, size: 54, nameW: 56, container: roleBox, slot: i }));

// ---------- 备注 ----------
ribbon('ribbon-white-leaves', 55, 994, 230, 52, '备注', { fs: 19, color: '#0a2850', dx: -20 });
panel(55, 1050, 620, 230, { name: '备注面板', fill: 'rgba(255,255,255,.22)' });
data.notes.forEach((note, i) => {
  add(decorImage('bullet-star', { x: 76, y: 1068 + i * 33, w: 13, h: 13, opacity: .95, name: '项目符号' }));
  add(text(note, {
    x: 96, y: 1064 + i * 33, w: 560, h: 30, size: 15, weight: 600, color: '#12365e', lineHeight: 1.4, name: '备注文字',
  }));
});
// 右下角只保留底图自带的水瓶，叠加装饰全部撤掉

// ---------- 主动 / 被动 / Link ----------
panel(45, 1292, 1000, 108, { name: '主动被动Link面板', fill: 'rgba(255,255,255,.22)' });
const loadout = data.loadout || {};
add(rect({ x: 65, y: 1300, w: 72, h: 32, fill: '#1a4a80', stroke: 'transparent', strokeWidth: 0, radius: 4, skewX: -12, name: '主动标签' }));
add(text('主动', { x: 65, y: 1306, w: 72, h: 22, size: 16, weight: 800, color: '#ffffff', align: 'center', name: '主动' }));
(loadout.active || []).forEach((item, i) => {
  add(icon(item.key, { x: 148 + i * 58, y: 1295, size: 50, name: '主动技能' }));
  if (item.label) add(text(item.label, { x: 128, y: 1347, w: 90, h: 18, size: 11, weight: 700, color: '#24558f', align: 'center', name: '主动名' }));
});
add(rect({ x: 300, y: 1300, w: 72, h: 32, fill: '#1a4a80', stroke: 'transparent', strokeWidth: 0, radius: 4, skewX: -12, name: '被动标签' }));
add(text('被动', { x: 300, y: 1306, w: 72, h: 22, size: 16, weight: 800, color: '#ffffff', align: 'center', name: '被动' }));
(loadout.passive || []).forEach((item, i) => {
  add(icon(item.key, { x: 380 + i * 55, y: 1295, size: 50, name: '被动技能' }));
  if (item.label) add(text(item.label, { x: 372 + i * 55, y: 1346, w: 58, h: 18, size: 10, weight: 700, color: '#24558f', align: 'center', name: '被动名' }));
});
add(rect({ x: 620, y: 1300, w: 62, h: 32, fill: '#1a4a80', stroke: 'transparent', strokeWidth: 0, radius: 4, skewX: -12, name: 'Link标签' }));
add(text('Link', { x: 620, y: 1306, w: 62, h: 22, size: 16, weight: 800, color: '#ffffff', align: 'center', name: 'Link' }));
(loadout.link || []).forEach((item, i) => {
  add(icon(item.key, { x: 690 + i * 55, y: 1295, size: 50, name: 'Link技能' }));
  if (item.label) add(text(item.label, { x: 682 + i * 55, y: 1346, w: 58, h: 18, size: 10.5, weight: 700, color: '#24558f', align: 'center', name: 'Link名' }));
});
(loadout.notes || []).forEach((note, i) => {
  add(text(note, {
    x: 820, y: 1305 + i * 15, w: 215, h: 14, size: 9, weight: 500, color: '#24558f', align: 'left', lineHeight: 1.2, name: 'Link备注',
  }));
});

// ---------- 署名（可选） ----------
const signatureText = data.signature || process.env.GUIDE_SIGNATURE || '';
if (signatureText) {
  add(text(signatureText, { x: 765, y: 1410, w: 280, h: 24, size: 15, weight: 800, color: '#0a2850', align: 'right', fontFamily: SMILEY, valign: 'middle', name: '署名' }));
}

// ---------- 保存 ----------
async function findExisting(slug) {
  const { guides } = await api('/__local/guides');
  return guides.find(guide => guide.slug === slug) || null;
}

const slug = 'gpt-water-poster';
const existing = await findExisting(slug);
let guide;
if (existing) {
  const current = await api(`/api/admin/guides/${existing.id}`);
  guide = current.guide;
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(COMPOSE_STATE_PATH, 'utf8')); } catch { previous = null; }
  if (previous && previous.version !== guide.version && !process.env.FORCE_COMPOSE) {
    throw new Error(`编辑台已在 v${previous.version} 之后改到 v${guide.version}。为防止覆盖，已停止 compose；确认合并后可用 FORCE_COMPOSE=1 重跑。`);
  }
} else {
  const blank = {
    canvas: { width: W, height: H },
    background: { color: '#dcecff', assetId: null, fit: 'cover', overlay: 0, overlayColor: '#000000' },
    layers: [],
  };
  const created = await api('/api/admin/guides', {
    method: 'POST',
    headers: { 'idempotency-key': id() },
    body: { title: '空想星灵·水瓶', description: 'GPT 海报版 · 可编辑图层', slug, document: blank },
  });
  guide = created.guide;
}

const bgTopPath = path.resolve(HERE, '../data/backgrounds/shuiping-gpt-bg-top.jpg');
const bgBottomPath = path.resolve(HERE, '../data/backgrounds/shuiping-gpt-bg-bottom.jpg');
const bgTopAssetId = await uploadFile(guide.id, bgTopPath);
const bgBottomAssetId = await uploadFile(guide.id, bgBottomPath);

// 上传所需装饰素材，并把 pending:<key> 替换成每个攻略自己的 assetId
const decorKeys = [...new Set(layers
  .filter(layer => layer.type === 'image' && typeof layer.assetId === 'string' && layer.assetId.startsWith('pending:'))
  .map(layer => layer.assetId.slice('pending:'.length)))];
const decorIds = {};
for (const key of decorKeys) {
  const item = DECOR_INDEX.find(entry => entry.key === key);
  if (!item) throw new Error(`decor-index 缺少：${key}`);
  decorIds[key] = await uploadFile(guide.id, path.join(DECOR_DIR, item.category, path.basename(item.file)));
}
for (const layer of layers) {
  if (layer.type === 'image' && typeof layer.assetId === 'string' && layer.assetId.startsWith('pending:')) {
    const key = layer.assetId.slice('pending:'.length);
    if (!decorIds[key]) throw new Error(`装饰未上传：${key}`);
    layer.assetId = decorIds[key];
  }
}

const backgroundLayers = [
  {
    id: id(), type: 'image', name: '背景·上段', x: 0, y: 0, w: W, h: 650,
    rotation: 0, opacity: 1, visible: true, locked: true,
    assetId: bgTopAssetId, fit: 'fill', role: 'bg-top',
  },
  {
    id: id(), type: 'image', name: '背景·下段', x: 0, y: 650, w: W, h: H - 650,
    rotation: 0, opacity: 1, visible: true, locked: true,
    assetId: bgBottomAssetId, fit: 'fill', role: 'bg-bottom',
  },
];
const document = {
  canvas: { width: W, height: H },
  background: { color: '#e1ecfd', assetId: null, fit: 'cover', overlay: 0, overlayColor: '#000000' },
  layers: [...backgroundLayers, ...layers],
};
// 槽位组在容器内水平居中；y 保持原值，避免覆盖手动微调。
for (const box of [clothesBox, mainBox, assistBox, coreBox, badgeBox, familiarBox, roleBox]) {
  const spec = box.container;
  const cols = Math.max(1, Number(spec.cols) || 1);
  const slotW = Math.max(20, Number(spec.slotW) || 62);
  const gapX = Math.max(0, Number(spec.gapX ?? spec.gap) || 0);
  const contentW = cols * slotW + (cols - 1) * gapX;
  const offsetX = (box.w - contentW) / 2;
  for (const item of document.layers.filter(layer => layer.bindTo === box.id && layer.role === 'slot-item')) {
    const col = Number(item.bind?.slot) % cols;
    item.x = box.x + offsetX + col * (slotW + gapX) + (slotW - item.w) / 2;
    syncBoundLayers(document, item.id);
  }
}
const allLayers = [...backgroundLayers, ...layers];
const overflow = allLayers.filter(layer => layer.x < -1 || layer.y < -1 || layer.x + layer.w > W + 1 || layer.y + layer.h > H + 1);
if (overflow.length) {
  throw new Error(`有图层超出画布：${overflow.map(layer => `${layer.name}(${layer.x},${layer.y},${layer.w},${layer.h})`).join('; ')}`);
}
fs.writeFileSync('/tmp/gpt-poster-doc.json', JSON.stringify(document));
console.error(`layers=${allLayers.length} decor=${decorKeys.length} bytes=${Buffer.byteLength(JSON.stringify(document))}`);
const saved = await api(`/api/admin/guides/${guide.id}`, {
  method: 'PUT',
  body: { title: guide.title, description: guide.description, slug: guide.slug, baseVersion: guide.version, document },
});
fs.writeFileSync(COMPOSE_STATE_PATH, JSON.stringify({ guideId: saved.guide.id, version: saved.guide.version, at: new Date().toISOString() }, null, 2));
console.log(JSON.stringify({
  id: saved.guide.id,
  version: saved.guide.version,
  layers: allLayers.length,
  url: `${BASE}/guide.html?draft=${saved.guide.id}`,
  editor: `${BASE}/editor.html?id=${saved.guide.id}`,
}, null, 2));
