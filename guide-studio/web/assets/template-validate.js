/*
 * template-validate.js — 母版 / 数据结构的静态校验。
 * 目标：改 template JSON 或 12 星座数据时，先给出明确错误，而不是等渲染出问题。
 */

const ELEMENT_KINDS = new Set([
  'text', 'rect', 'line', 'ribbon', 'badge', 'iconSlot', 'iconGrid',
  'dashedRect', 'bracketNote', 'portrait', 'legend',
  'equipList', 'equipGrid', 'chipList', 'textList',
]);

const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const isString = value => typeof value === 'string';

export function validateMasterTemplate(template) {
  const errors = [];
  const warnings = [];
  const add = (index, kind, name, message) => errors.push({ index, kind, name: name || null, message });
  if (!template || typeof template !== 'object') {
    return { ok: false, errors: [{ index: -1, kind: null, name: null, message: '模板不是对象' }], warnings, counts: {} };
  }
  const width = template.canvas?.width;
  const height = template.canvas?.height;
  if (!Number.isInteger(width) || width < 640 || width > 4096) add(-1, 'canvas', null, 'canvas.width 必须是 640–4096 的整数');
  if (!Number.isInteger(height) || height < 640 || height > 4096) add(-1, 'canvas', null, 'canvas.height 必须是 640–4096 的整数');
  if (!isString(template.id) || !template.id.trim()) add(-1, 'meta', null, '缺少 id');
  if (!Array.isArray(template.elements) || template.elements.length === 0) {
    add(-1, 'elements', null, '缺少 elements 数组');
    return { ok: false, errors, warnings, counts: {} };
  }

  const counts = {};
  const slotIds = new Set();
  template.elements.forEach((element, index) => {
    const kind = element?.kind;
    const name = element?.name;
    counts[kind] = (counts[kind] || 0) + 1;
    if (!ELEMENT_KINDS.has(kind)) {
      add(index, kind, name, `未知 kind：${kind}`);
      return;
    }
    if (!isNumber(element.x) || !isNumber(element.y)) {
      add(index, kind, name, '缺少数字 x/y');
    } else if (Number.isInteger(width) && Number.isInteger(height)
      && (element.x < -200 || element.y < -200 || element.x > width + 200 || element.y > height + 200)) {
      add(index, kind, name, `坐标超出画布：(${element.x}, ${element.y})`);
    }
    if (element.slotId) {
      if (slotIds.has(element.slotId)) add(index, kind, name, `slotId 重复：${element.slotId}`);
      slotIds.add(element.slotId);
    }

    if (kind === 'text' || kind === 'ribbon' || kind === 'bracketNote') {
      if (!isNumber(element.w) || element.w <= 0) add(index, kind, name, '缺少正数 w');
      if (kind !== 'bracketNote' && (!isNumber(element.fontSize) || element.fontSize < 8 || element.fontSize > 400)) {
        add(index, kind, name, 'fontSize 必须是 8–400');
      }
      if (kind === 'text' && element.data === undefined && element.text === undefined) {
        add(index, kind, name, 'text 元素需要 text 或 data');
      }
    }
    if (kind === 'rect' || kind === 'dashedRect' || kind === 'portrait') {
      if (!isNumber(element.w) || element.w <= 0) add(index, kind, name, '缺少正数 w');
      if (!isNumber(element.h) || element.h <= 0) add(index, kind, name, '缺少正数 h');
    }
    if (kind === 'badge') {
      if (!isNumber(element.size) || element.size <= 0) add(index, kind, name, '缺少正数 size');
    }
    if (kind === 'iconSlot') {
      if (!isNumber(element.size) || element.size <= 0) add(index, kind, name, '缺少正数 size');
      if (element.data === undefined && element.value === undefined) add(index, kind, name, 'iconSlot 需要 data 或 value');
    }
    if (kind === 'iconGrid') {
      if (!isNumber(element.size) || element.size <= 0) add(index, kind, name, '缺少正数 size');
      if (!isNumber(element.count) || element.count < 1) add(index, kind, name, '缺少正数 count');
      if (!isNumber(element.columns) || element.columns < 1) add(index, kind, name, '缺少正数 columns');
      if (element.data === undefined) add(index, kind, name, 'iconGrid 需要 data');
    }
    if (kind === 'equipList' || kind === 'equipGrid' || kind === 'chipList' || kind === 'textList') {
      if (!isString(element.data) || !element.data.trim()) add(index, kind, name, '缺少 data 路径');
      if (kind === 'textList' && (!isNumber(element.w) || element.w <= 0)) add(index, kind, name, '缺少正数 w');
      if (kind === 'equipGrid') {
        if (!isNumber(element.columns) || element.columns < 1) add(index, kind, name, '缺少正数 columns');
        if (!isNumber(element.cellW) || element.cellW <= 0) add(index, kind, name, '缺少正数 cellW');
        if (!isNumber(element.cellH) || element.cellH <= 0) add(index, kind, name, '缺少正数 cellH');
      }
    }
    if (kind === 'legend') {
      if (!isNumber(element.w) || element.w <= 0) add(index, kind, name, '缺少正数 w');
      if (!isNumber(element.h) || element.h <= 0) add(index, kind, name, '缺少正数 h');
      if (element.priority !== undefined && !Array.isArray(element.priority)) add(index, kind, name, 'priority 必须是数组');
      if (element.sources !== undefined && !Array.isArray(element.sources)) add(index, kind, name, 'sources 必须是数组');
    }
    if (kind === 'line' && !isNumber(element.x2) && !isNumber(element.w)) {
      add(index, kind, name, 'line 需要 x2/w');
    }
    if (element.data !== undefined && !isString(element.data)) add(index, kind, name, 'data 必须是字符串路径');
  });

  if (Array.isArray(template.dataFields) && template.dataFields.length === 0) warnings.push('dataFields 为空');
  return { ok: errors.length === 0, errors, warnings, counts };
}

function validateIconList(list, label, errors, warnings, max) {
  if (list === undefined) return;
  if (!Array.isArray(list)) {
    errors.push({ path: label, message: '必须是数组' });
    return;
  }
  if (max && list.length > max) warnings.push(`${label} 有 ${list.length} 项，母版最多显示 ${max} 项`);
  list.forEach((entry, index) => {
    if (isString(entry) && entry.trim()) return;
    if (!entry || typeof entry !== 'object') {
      errors.push({ path: `${label}.${index}`, message: '必须是装备名或 {name/key}' });
      return;
    }
    const name = entry.name || entry.title || entry.key;
    if (!isString(name) || !name.trim()) errors.push({ path: `${label}.${index}`, message: '缺少 name/key' });
    if (entry.priority !== undefined && ![0, 1, 2, 3, '0', '1', '2', '3', '核', 'core'].includes(entry.priority)) {
      errors.push({ path: `${label}.${index}.priority`, message: 'priority 只能是 核/0/1/2/3' });
    }
    if (entry.source !== undefined && entry.source !== null && !/^[A-Ga-g]$/.test(String(entry.source))) {
      errors.push({ path: `${label}.${index}.source`, message: 'source 只能是 A–G' });
    }
  });
}

export function validateGuideData(data) {
  const errors = [];
  const warnings = [];
  const push = (path, message) => errors.push({ path, message });
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, errors: [{ path: '', message: '数据不是对象' }], warnings };
  }
  if (!isString(data.title) || !data.title.trim()) push('title', '缺少标题');
  else if (data.title.length > 160) push('title', '标题超过 160 字');
  if (data.warning !== undefined && !isString(data.warning)) push('warning', 'warning 必须是字符串');
  if (data.version !== undefined && (typeof data.version !== 'object' || Array.isArray(data.version))) push('version', 'version 必须是对象');

  if (data.core !== undefined) {
    if (typeof data.core !== 'object') push('core', 'core 必须是对象');
    else {
      if (data.core.label !== undefined && !isString(data.core.label)) push('core.label', 'label 必须是字符串');
      if (Array.isArray(data.core.items)) {
        if (data.core.items.length > 2) warnings.push('core.items 超过 2 个，母版只显示前 2 个');
        data.core.items.forEach((item, index) => validateIconList([item], `core.items.${index}`, errors, warnings));
      } else if (data.core.items !== undefined) push('core.items', 'items 必须是数组');
    }
  }

  if (data.formula !== undefined) {
    validateIconList(data.formula, 'formula', errors, warnings, 7);
  }
  if (data.sets !== undefined) {
    if (!Array.isArray(data.sets)) push('sets', '必须是数组');
    else {
      if (data.sets.length > 2) warnings.push('sets 超过 2 组，母版只显示前 2 组');
      data.sets.forEach((set, index) => {
        if (!set || typeof set !== 'object') { push(`sets.${index}`, '必须是对象'); return; }
        if (set.label !== undefined && !isString(set.label)) push(`sets.${index}.label`, 'label 必须是字符串');
        validateIconList(set.icons, `sets.${index}.icons`, errors, warnings, 7);
        if (set.note !== undefined && !isString(set.note)) push(`sets.${index}.note`, 'note 必须是字符串');
      });
    }
  }
  if (data.categories !== undefined) {
    if (!Array.isArray(data.categories)) push('categories', '必须是数组');
    else {
      if (data.categories.length > 4) warnings.push('categories 超过 4 组，母版只显示前 4 组');
      data.categories.forEach((category, index) => {
        if (!category || typeof category !== 'object') { push(`categories.${index}`, '必须是对象'); return; }
        if (!isString(category.title) || !category.title.trim()) push(`categories.${index}.title`, '缺少 title');
        validateIconList(category.icons, `categories.${index}.icons`, errors, warnings, 4);
        if (category.note !== undefined && !isString(category.note)) push(`categories.${index}.note`, 'note 必须是字符串');
      });
    }
  }
  if (data.details !== undefined) {
    if (typeof data.details !== 'object') push('details', 'details 必须是对象');
    else {
      validateIconList(data.details.link, 'details.link', errors, warnings, 2);
      if (data.details.groups !== undefined) {
        if (!Array.isArray(data.details.groups)) push('details.groups', '必须是数组');
        else data.details.groups.forEach((group, index) => validateIconList(group?.icons, `details.groups.${index}.icons`, errors, warnings, 3));
      }
      if (data.details.notes !== undefined && !Array.isArray(data.details.notes)) push('details.notes', '必须是数组');
    }
  }
  if (data.portrait !== undefined && !isString(data.portrait)) push('portrait', 'portrait 必须是路径字符串');
  return { ok: errors.length === 0, errors, warnings };
}
