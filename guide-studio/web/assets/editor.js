import { api, ApiError, uploadAsset } from './api.js';
import {
  createEmptyDocument, createStarterDocument, createPortraitStarterDocument, createDemoDocument, createTextLayer, createRectLayer,
  createLineLayer, createIconLayer, createUploadedImageLayer, uid,
  CANVAS_WIDTH, CANVAS_HEIGHT, DEFAULT_FONT,
} from './document.js?v=3';
import { renderDocument, exportDocumentPng } from './render.js?v=12';
import { applyOps, syncBoundLayers, resolvePriority, PRIORITY_COLORS, SOURCE_COLORS } from './ops.js?v=6';
import { attachAliasesToSearch } from './icon-lookup.js';
import { initLocalBanner, uiIcon, toast, errorMessage, setBusy } from './ui.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const clone = value => JSON.parse(JSON.stringify(value));
const canonical = value => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const MOBILE_DRAFT = new URLSearchParams(location.search).get('id');
if (MOBILE_DRAFT) {
  const mobileLink = document.querySelector('#mobile-view-link');
  if (mobileLink) mobileLink.href = `/guide.html?draft=${encodeURIComponent(MOBILE_DRAFT)}`;
}
const HISTORY_LIMIT = 40;
const GRID_SIZE = 20;
const CONTAINER_DEFAULT = { cols: 3, rows: 2, slotW: 86, slotH: 104, gap: 8, pad: 12, itemSize: 62 };
const SPLIT_Y = 650;
const EXTEND_HEIGHT = 110;

const els = {
  studio: $('#studio'), auth: $('#auth-panel'), authForm: $('#auth-form'), authUsername: $('#auth-username'), authPassword: $('#auth-password'), authInvite: $('#auth-invite'),
  authLoginBtn: $('#auth-login-btn'), authRegisterBtn: $('#auth-register-btn'), authError: $('#auth-error'),
  access: $('#access-panel'), accessTitle: $('#access-title'), accessMessage: $('#access-message'), accessHome: $('#access-home'), logout: $('#logout-btn'),
  title: $('#guide-title'), docTitle: $('#doc-title'), slug: $('#doc-slug'), description: $('#doc-description'),
  canvasSize: $('#canvas-size'), canvasWidth: $('#canvas-width'), canvasHeight: $('#canvas-height'), applyCanvasSize: $('#apply-canvas-size'), statusSize: $('#status-size'),
  saveState: $('#save-state'), account: $('#editor-account'), undo: $('#undo-btn'), redo: $('#redo-btn'),
  preview: $('#preview-btn'), export: $('#export-btn'), submit: $('#submit-btn'), publish: $('#publish-btn'),
  stageMount: $('#stage-mount'), wrap: $('#canvas-wrap'), sizer: $('#canvas-sizer'), viewport: $('#canvas-viewport'),
  selection: $('#selection-overlay'), selectionBox: $('#selection-box'), dropHint: $('#drop-hint'),
  layers: $('#layers-list'), properties: $('#properties-form'), iconResults: $('#icon-results'), iconCount: $('#icon-count'),
  iconSearch: $('#icon-search'), iconType: $('#icon-type'), zoomLabel: $('#zoom-label'), statusZoom: $('#status-zoom'), statusMessage: $('#status-message'),
  bgColor: $('#bg-color'), bgFit: $('#bg-fit'), bgOverlay: $('#bg-overlay'), bgOverlayValue: $('#bg-overlay-value'), bgOverlayColor: $('#bg-overlay-color'),
  bgFile: $('#bg-file'), bgUpload: $('#bg-upload'), bgClear: $('#bg-clear'), bgAssetState: $('#bg-asset-state'),
  imageFile: $('#image-file'), refFile: $('#ref-file'), refBtn: $('#ref-btn'), refOverlay: $('#ref-overlay'), refImage: $('#ref-image'), refOpacity: $('#ref-opacity'),
  templateDialog: $('#template-dialog'),
  conflict: $('#conflict-banner'), conflictVersion: $('#conflict-version'), conflictReload: $('#conflict-reload'), conflictCopy: $('#conflict-copy'),
};

const state = {
  previewMode: PREVIEW,
  localMode: false,
  session: null,
  guide: null,
  doc: null,
  selectedId: null,
  tool: 'select',
  zoom: 0.35,
  fitMode: true,
  snap: true,
  grid: false,
  icons: [],
  iconMap: new Map(),
  abbreviations: {},
  equipmentProfiles: new Map(),
  equipmentProfileAliases: new Map(),
  history: [],
  historyIndex: -1,
  dirty: false,
  revision: 0,
  savePromise: null,
  saveTimer: null,
  saveUnknown: false,
  saveBlocked: false,
  conflict: false,
  drag: null,
  lastStageTap: null,
  spaceDown: false,
  renderFrame: null,
  iconOffset: 0,
  pendingImagePoint: null,
  pendingCreate: null,
  remoteTimer: null,
  syncing: false,
  refUrl: null,
};

function setSaveState(text, mode = '') {
  els.saveState.textContent = text;
  els.saveState.className = `save-state ${mode}`.trim();
  const blocked = state.previewMode || mode === 'saving' || mode === 'unknown' || mode === 'error' || state.conflict;
  els.submit.disabled = blocked;
  els.publish.disabled = blocked;
}

function scheduleSave(delay = 1200) {
  if (!state.guide || state.previewMode || state.conflict || state.saveBlocked || state.saveUnknown || !SLUG.test(state.guide.slug || '')) return;
  clearTimeout(state.saveTimer);
  setSaveState('等待保存…');
  state.saveTimer = setTimeout(() => saveDraft({ silent: true }), delay);
}

function markDirty() {
  state.dirty = true;
  state.saveBlocked = false;
  state.revision += 1;
  scheduleSave();
}

function pushHistory() {
  const serialized = canonical(state.doc);
  if (state.history[state.historyIndex] === serialized) return;
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(serialized);
  if (state.history.length > HISTORY_LIMIT) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  els.undo.disabled = state.historyIndex <= 0;
  els.redo.disabled = state.historyIndex >= state.history.length - 1;
}

function undo() {
  if (state.historyIndex <= 0) return;
  state.historyIndex -= 1;
  state.doc = JSON.parse(state.history[state.historyIndex]);
  state.selectedId = null;
  renderAll();
  syncControls();
  markDirty();
  updateHistoryButtons();
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) return;
  state.historyIndex += 1;
  state.doc = JSON.parse(state.history[state.historyIndex]);
  state.selectedId = null;
  renderAll();
  syncControls();
  markDirty();
  updateHistoryButtons();
}

function scheduleRender() {
  if (state.renderFrame) return;
  state.renderFrame = requestAnimationFrame(() => {
    state.renderFrame = null;
    renderStage();
    renderSelection();
  });
}

function showReference(src) {
  if (state.refUrl && state.refUrl !== src) URL.revokeObjectURL(state.refUrl);
  state.refUrl = src;
  els.refImage.src = src;
  els.refOverlay.hidden = false;
  els.refOverlay.style.opacity = String(els.refOpacity.value);
  els.refBtn.classList.add('active');
}

function hideReference() {
  els.refOverlay.hidden = true;
  els.refBtn.classList.remove('active');
}

function clearReference() {
  if (state.refUrl) URL.revokeObjectURL(state.refUrl);
  state.refUrl = null;
  els.refImage.removeAttribute('src');
  hideReference();
}

function renderStage() {
  if (!state.doc) return;
  const stage = renderDocument(state.doc);
  renderContainerGuides(stage);
  renderSplitGuide(stage);
  els.stageMount.replaceChildren(stage);
  measureAutoText();
}

function renderContainerGuides(stage) {
  for (const container of state.doc.layers) {
    if (container.role !== 'container' || container.visible === false) continue;
    const spec = container.container || CONTAINER_DEFAULT;
    const cols = Math.max(1, Number(spec.cols) || 4);
    const rows = Math.max(1, Number(spec.rows) || 2);
    const overlay = document.createElement('div');
    overlay.className = 'container-slot-overlay';
    overlay.style.left = `${container.x}px`;
    overlay.style.top = `${container.y}px`;
    overlay.style.width = `${container.w}px`;
    overlay.style.height = `${container.h}px`;
    const itemSize = Math.max(20, Number(spec.itemSize) || 62);
    const offsetY = Number(spec.itemOffsetY) || 0;
    for (let index = 0; index < cols * rows; index += 1) {
      const cell = containerSlotRect(container, index);
      // 参考框只框住图标本身，不把下方名称空间也画进去。
      const guide = document.createElement('div');
      guide.className = 'container-slot-guide';
      guide.style.left = `${cell.x + (cell.w - itemSize) / 2 - container.x}px`;
      guide.style.top = `${cell.y + offsetY - container.y}px`;
      guide.style.width = `${itemSize}px`;
      guide.style.height = `${itemSize}px`;
      overlay.append(guide);
    }
    stage.append(overlay);
  }
}

/** 自适应高度文字：渲染后按真实高度回写 layer.h，保证选中框和导出对齐。 */
function measureAutoText() {
  for (const node of els.stageMount.querySelectorAll('.guide-layer[data-layer-type="text"]')) {
    const layer = state.doc.layers.find(item => item.id === node.dataset.layerId);
    if (!layer || !layer.autoHeight) continue;
    const height = Math.ceil(node.getBoundingClientRect().height / (state.zoom || 1));
    if (height > 0 && Math.abs(height - layer.h) > 1) layer.h = height;
  }
}

function hostLayer(layer) {
  if (!layer?.bindTo) return layer;
  // 容器里的装备虽然 bindTo 容器，但仍然要选中装备本身，而不是整个容器。
  if (layer.role === 'slot-item') return layer;
  return state.doc.layers.find(item => item.id === layer.bindTo) || layer;
}

function selectedLayer() {
  return state.doc?.layers.find(layer => layer.id === state.selectedId) || null;
}

function renderSelection() {
  const layer = selectedLayer();
  if (!layer || !layer.visible) {
    els.selection.hidden = true;
    return;
  }
  els.selection.hidden = false;
  els.selectionBox.style.left = `${layer.x}px`;
  els.selectionBox.style.top = `${layer.y}px`;
  els.selectionBox.style.width = `${layer.w}px`;
  els.selectionBox.style.height = `${layer.h}px`;
  els.selectionBox.style.transform = `rotate(${layer.rotation}deg)`;
  els.selectionBox.style.borderStyle = layer.locked ? 'dashed' : 'solid';
  $$('.selection-handle').forEach(handle => { handle.hidden = layer.locked || layer.rotation !== 0; });
}

function layerTypeLabel(type) {
  return { text: '文字', image: '图片', rect: '色块', line: '线条' }[type] || type;
}

function renderLayers() {
  if (!state.doc) return;
  els.layers.replaceChildren();
  // 绑定子层（边框/标签/名称）不单独出现在图层列表里，整组只显示宿主装备。
  const list = state.doc.layers.filter(layer => !layer.bindTo && layer.role !== 'bg-top' && layer.role !== 'bg-bottom').slice().reverse();
  for (const layer of list) {
    const item = document.createElement('div');
    item.className = `layer-item${layer.id === state.selectedId ? ' selected' : ''}`;
    item.dataset.layerId = layer.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    const icon = document.createElement('span');
    icon.innerHTML = uiIcon(layer.type === 'image' ? 'image' : layer.type === 'line' ? 'line' : layer.type === 'rect' ? 'rect' : 'text', 15);
    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = layer.name || layerTypeLabel(layer.type);
    const type = document.createElement('span');
    type.className = 'layer-type';
    type.textContent = layerTypeLabel(layer.type);
    const actions = document.createElement('div');
    actions.className = 'layer-actions';
    const visibility = document.createElement('button');
    visibility.type = 'button';
    visibility.className = 'layer-action';
    visibility.title = layer.visible ? '隐藏' : '显示';
    visibility.setAttribute('aria-label', visibility.title);
    visibility.innerHTML = uiIcon('eye', 14);
    visibility.style.opacity = layer.visible ? '1' : '.35';
    visibility.addEventListener('click', event => {
      event.stopPropagation();
      layer.visible = !layer.visible;
      pushHistory();
      markDirty();
      renderAll();
    });
    const lock = document.createElement('button');
    lock.type = 'button';
    lock.className = 'layer-action';
    lock.title = layer.locked ? '解锁' : '锁定';
    lock.setAttribute('aria-label', lock.title);
    lock.innerHTML = uiIcon('lock', 14);
    lock.style.opacity = layer.locked ? '1' : '.35';
    lock.addEventListener('click', event => {
      event.stopPropagation();
      layer.locked = !layer.locked;
      pushHistory();
      markDirty();
      renderAll();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'layer-action';
    remove.title = '删除';
    remove.setAttribute('aria-label', '删除');
    remove.innerHTML = uiIcon('trash', 14);
    remove.addEventListener('click', event => {
      event.stopPropagation();
      deleteLayer(layer.id);
    });
    actions.append(visibility, lock, remove);
    item.append(icon, name, type, actions);
    item.addEventListener('click', () => selectLayer(layer.id));
    item.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectLayer(layer.id);
      }
    });
    els.layers.append(item);
  }
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = '暂无图层';
    els.layers.append(empty);
  }
}

let propertyCounter = 0;
function field(label, control, full = false) {
  const wrapper = document.createElement('div');
  wrapper.className = `field${full ? ' full' : ''}`;
  const text = document.createElement('label');
  const id = `prop-${propertyCounter++}`;
  control.id = id;
  text.htmlFor = id;
  text.textContent = label;
  wrapper.append(text, control);
  return wrapper;
}

function numberControl(prop, value, { min = -10000, max = 10000, step = 1 } = {}) {
  const input = document.createElement('input');
  input.className = 'input';
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.dataset.prop = prop;
  return input;
}

function colorControl(prop, value) {
  const input = document.createElement('input');
  input.className = 'color-input';
  input.type = 'color';
  input.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  input.dataset.prop = prop;
  return input;
}

function textControl(prop, value, { multiline = false, maxlength = 5000 } = {}) {
  const control = document.createElement(multiline ? 'textarea' : 'input');
  control.className = multiline ? 'textarea' : 'input';
  control.value = value;
  control.maxLength = maxlength;
  control.dataset.prop = prop;
  return control;
}

function selectControl(prop, value, options) {
  const select = document.createElement('select');
  select.className = 'select';
  select.dataset.prop = prop;
  for (const [optionValue, label] of options) {
    const option = document.createElement('option');
    option.value = optionValue;
    option.textContent = label;
    select.append(option);
  }
  select.value = String(value);
  return select;
}

function checkControl(prop, checked, label) {
  const wrapper = document.createElement('label');
  wrapper.className = 'field-label';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.dataset.prop = prop;
  const text = document.createElement('span');
  text.textContent = label;
  wrapper.append(input, text);
  return wrapper;
}

function renderProperties() {
  const layer = selectedLayer();
  els.properties.replaceChildren();
  if (!layer) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.textContent = '未选择图层';
    els.properties.append(empty);
    return;
  }
  const common = document.createElement('div');
  common.className = 'property-grid';
  common.append(
    field('图层名称', textControl('name', layer.name, { maxlength: 32 }), true),
    field('X', numberControl('x', layer.x)),
    field('Y', numberControl('y', layer.y)),
    field('宽', numberControl('w', layer.w, { min: 1 })),
    field('高', numberControl('h', layer.h, { min: 1 })),
    field('旋转', numberControl('rotation', layer.rotation, { min: -360, max: 360 })),
    field('不透明度', numberControl('opacity', layer.opacity, { min: 0, max: 1, step: 0.05 })),
  );
  const flags = document.createElement('div');
  flags.className = 'property-grid';
  flags.append(checkControl('visible', layer.visible, '显示'), checkControl('locked', layer.locked, '锁定'));
  els.properties.append(common, flags);

  if (layer.type === 'text') {
    const grid = document.createElement('div');
    grid.className = 'property-grid';
    grid.append(
      field('文字内容', textControl('text', layer.text, { multiline: true }), true),
      field('字号', numberControl('fontSize', layer.fontSize, { min: 8, max: 400 })),
      field('文字颜色', colorControl('color', layer.color)),
      field('字重', selectControl('fontWeight', layer.fontWeight, [[400, '常规 400'], [500, '中等 500'], [600, '半粗 600'], [700, '粗体 700'], [800, '特粗 800'], [900, '黑体 900']])),
      field('对齐', selectControl('textAlign', layer.textAlign, [['left', '左对齐'], ['center', '居中'], ['right', '右对齐']])),
      field('行高', numberControl('lineHeight', layer.lineHeight, { min: 0.8, max: 3, step: 0.05 })),
      field('字体', selectControl('fontFamily', layer.fontFamily, [
        [DEFAULT_FONT, '系统黑体'], ['"Songti SC","SimSun",serif', '宋体'], ['"Arial",sans-serif', 'Arial'], ['"Courier New",monospace', '等宽'],
      ])),
    );
    els.properties.append(grid);
  }
  if (layer.type === 'image') {
    const grid = document.createElement('div');
    grid.className = 'property-grid';
    grid.append(field('填充方式', selectControl('fit', layer.fit, [['contain', '完整显示'], ['cover', '填满裁剪'], ['fill', '拉伸']])));
    const border = state.doc.layers.find(item => item.bindTo === layer.id && item.role === 'border');
    const badge = state.doc.layers.find(item => item.bindTo === layer.id && item.role === 'badge-text');

    const decorate = document.createElement('div');
    decorate.className = 'property-grid';
    const priorityLabel = document.createElement('label');
    priorityLabel.className = 'field';
    priorityLabel.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '优先级边框' }));
    const priority = document.createElement('select');
    priority.className = 'select';
    priority.append(new Option('无', ''), new Option('核（绝对核心，金）', 'core'), new Option('① 最高优先（红）', '1'), new Option('② 次优先（橙）', '2'), new Option('③ 过渡（蓝）', '3'));
    priority.value = border ? ({ [PRIORITY_COLORS[0]]: 'core', [PRIORITY_COLORS[1]]: '1', [PRIORITY_COLORS[2]]: '2', [PRIORITY_COLORS[3]]: '3' }[border.stroke] || '') : '';
    priority.addEventListener('change', () => {
      runLocalOps([{ op: 'setBorder', target: layer.id, priority: priority.value, remove: !priority.value }]);
    });
    priorityLabel.append(priority);

    const sourceLabel = document.createElement('label');
    sourceLabel.className = 'field';
    sourceLabel.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '来源角标' }));
    const source = document.createElement('select');
    source.className = 'select';
    source.append(new Option('无', ''));
    for (const letter of Object.keys(SOURCE_COLORS)) source.append(new Option(letter, letter));
    source.value = badge?.text || '';
    source.addEventListener('change', () => {
      runLocalOps([{ op: 'setBadge', target: layer.id, text: source.value, remove: !source.value }]);
    });
    sourceLabel.append(source);
    decorate.append(priorityLabel, sourceLabel);

    const note = document.createElement('p');
    note.className = 'hint';
    const iconEntry = layer.iconKey ? state.iconMap.get(layer.iconKey) : null;
    note.textContent = layer.iconKey
      ? `图标键：${layer.iconKey}${iconEntry?.placeholder ? '（缺图占位，请替换）' : ''} · 在左侧点图标可直接替换`
      : '上传图片已绑定到当前攻略。';
    els.properties.append(grid, decorate, note);
  }
  if (layer.type === 'rect') {
    const grid = document.createElement('div');
    grid.className = 'property-grid';
    grid.append(
      field('填充', colorControl('fill', layer.fill)),
      field('描边', colorControl('stroke', layer.stroke)),
      field('描边宽度', numberControl('strokeWidth', layer.strokeWidth, { min: 0, max: 50 })),
      field('圆角', numberControl('radius', layer.radius, { min: 0, max: 300 })),
    );
    els.properties.append(grid);
    if (layer.role === 'container') {
      const spec = layer.container || (layer.container = { ...CONTAINER_DEFAULT });
      const containerGrid = document.createElement('div');
      containerGrid.className = 'property-grid';
      const removeOutOfRange = () => {
        const total = Math.max(1, (Number(spec.cols) || 4) * (Number(spec.rows) || 2));
        const doomed = new Set();
        const collect = hostId => {
          for (const item of state.doc.layers) {
            if (item.bindTo === hostId && !doomed.has(item.id)) {
              doomed.add(item.id);
              collect(item.id);
            }
          }
        };
        for (const item of state.doc.layers) {
          if (item.bindTo === layer.id && item.role === 'slot-item' && Number(item.bind?.slot) >= total) {
            doomed.add(item.id);
            collect(item.id);
          }
        }
        if (doomed.size) state.doc.layers = state.doc.layers.filter(item => !doomed.has(item.id));
      };
      const containerField = (prop, label, min = 1) => {
        const wrapper = document.createElement('label');
        wrapper.className = 'field';
        const span = document.createElement('span');
        span.className = 'field-label';
        span.textContent = label;
        const input = document.createElement('input');
        input.className = 'input';
        input.type = 'number';
        input.min = String(min);
        const fallback = { gapX: spec.gap, gapY: spec.gap, padX: spec.pad, padY: spec.pad }[prop];
        input.value = String(spec[prop] ?? fallback ?? CONTAINER_DEFAULT[prop] ?? 0);
        input.addEventListener('change', () => {
          const value = Math.max(min, Math.round(Number(input.value) || min));
          spec[prop] = value;
          if (prop === 'cols' || prop === 'rows') removeOutOfRange();
          syncContainerGeometry(layer);
          syncBoundLayers(state.doc, layer.id);
          pushHistory();
          markDirty();
          renderAll();
        });
        wrapper.append(span, input);
        return wrapper;
      };
      containerGrid.append(
        containerField('cols', '列数'),
        containerField('rows', '行数'),
        containerField('slotW', '单格宽', 24),
        containerField('slotH', '单格高', 24),
        containerField('gapX', '横向间距', 0),
        containerField('gapY', '纵向间距', 0),
        containerField('padX', '左右留白', 0),
        containerField('padY', '上边距', 0),
        containerField('itemSize', '格内图标大小', 20),
      );
      const title = document.createElement('div');
      title.className = 'container-props-title';
      title.textContent = `容器布局 · ${Number(spec.cols) || 4} × ${Number(spec.rows) || 2}`;
      const note = document.createElement('p');
      note.className = 'hint';
      note.textContent = '槽位组在容器内自动水平居中；改行列后容器会自动扩展。';
      els.properties.append(title, containerGrid, note);
    }
  }
  if (layer.type === 'line') {
    const grid = document.createElement('div');
    grid.className = 'property-grid';
    grid.append(
      field('线条颜色', colorControl('stroke', layer.stroke)),
      field('线条宽度', numberControl('strokeWidth', layer.strokeWidth, { min: 1, max: 50 })),
      checkControl('arrowEnd', layer.arrowEnd, '箭头'),
    );
    els.properties.append(grid);
  }
}

function extendCanvasAtSplit() {
  if (!state.doc) return;
  const shift = EXTEND_HEIGHT;
  state.doc.canvas.height += shift;
  for (const layer of state.doc.layers) {
    if (layer.role === 'bg-top') continue;
    if (layer.role === 'bg-bottom' || layer.y >= SPLIT_Y - 20) layer.y += shift;
  }
  const spacer = createRectLayer({
    name: '加长段 110px',
    x: 0, y: SPLIT_Y, w: state.doc.canvas.width, h: shift,
    fill: '#e1ecfd', stroke: 'transparent', strokeWidth: 0, radius: 0,
  });
  spacer.role = 'spacer';
  spacer.locked = true;
  const topIndex = state.doc.layers.findIndex(layer => layer.role === 'bg-top');
  state.doc.layers.splice(topIndex >= 0 ? topIndex + 1 : 0, 0, spacer);
  pushHistory();
  markDirty();
  renderAll();
  fitCanvas();
  toast(`已在 y=${SPLIT_Y} 处加高 ${shift}px`, 'success');
}

function renderSplitGuide(stage) {
  if (!state.doc) return;
  const guide = document.createElement('div');
  guide.className = 'split-guide';
  guide.style.top = `${SPLIT_Y}px`;
  guide.style.width = `${state.doc.canvas.width}px`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'split-add-btn';
  button.textContent = '＋ 加一行 110px';
  button.title = `在 y=${SPLIT_Y} 处插入 110px，并整体下移下方内容`;
  button.addEventListener('pointerdown', event => event.stopPropagation());
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    extendCanvasAtSplit();
  });
  guide.append(button);
  stage.append(guide);
}

function renderAll() {
  els.wrap.classList.toggle('grid-on', state.grid);
  renderStage();
  renderLayers();
  renderSelection();
  renderProperties();
  updateHistoryButtons();
}

function selectLayer(id) {
  const target = id ? state.doc.layers.find(item => item.id === id) : null;
  state.selectedId = hostLayer(target)?.id || null;
  renderSelection();
  renderLayers();
  renderProperties();
}

function addLayer(layer, { focusText = false } = {}) {
  state.doc.layers.push(layer);
  state.selectedId = layer.id;
  pushHistory();
  markDirty();
  renderAll();
  if (focusText) requestAnimationFrame(() => els.properties.querySelector('[data-prop="text"]')?.focus());
}

function runLocalOps(ops) {
  try {
    const outcome = applyOps(state.doc, ops);
    state.doc = outcome.document;
    pushHistory();
    markDirty();
    renderAll();
    return outcome;
  } catch (error) {
    toast(error?.message || '操作失败', 'error');
    return null;
  }
}

function deleteLayer(id) {
  const layer = state.doc.layers.find(item => item.id === id);
  if (!layer || layer.locked) {
    if (layer?.locked) toast('图层已锁定，请先解锁', 'error');
    return;
  }
  const boundIds = new Set();
  const collect = hostId => {
    for (const item of state.doc.layers) {
      if (item.bindTo === hostId && !boundIds.has(item.id)) {
        boundIds.add(item.id);
        collect(item.id);
      }
    }
  };
  collect(id);
  state.doc.layers = state.doc.layers.filter(item => item.id !== id && !boundIds.has(item.id));
  if (state.selectedId === id) state.selectedId = null;
  pushHistory();
  markDirty();
  renderAll();
}

function duplicateLayer() {
  const layer = selectedLayer();
  if (!layer) return;
  const children = state.doc.layers.filter(item => item.bindTo === layer.id);
  const copy = clone(layer);
  copy.id = uid();
  copy.name = `${layer.name || layerTypeLabel(layer.type)} 副本`.slice(0, 32);
  copy.x += 28;
  copy.y += 28;
  copy.locked = false;
  state.doc.layers.push(copy);
  for (const child of children) {
    const childCopy = clone(child);
    childCopy.id = uid();
    childCopy.bindTo = copy.id;
    childCopy.x += 28;
    childCopy.y += 28;
    state.doc.layers.push(childCopy);
  }
  state.selectedId = copy.id;
  pushHistory();
  markDirty();
  renderAll();
}

function setTool(tool) {
  state.tool = tool;
  $$('[data-tool]').forEach(button => button.classList.toggle('active', button.dataset.tool === tool));
  els.wrap.classList.remove('tool-select', 'tool-pan', 'tool-text', 'tool-rect', 'tool-container', 'tool-line', 'tool-image');
  els.wrap.classList.add(`tool-${tool}`);
  const messages = {
    select: '拖动图层移动；选中后可缩放。平移画布可切到“手”工具，或按住空格/中键拖动。',
    pan: '拖动画布平移视图；滚轮仍可上下滚动。',
    text: '点击画布添加文字，并在右侧编辑内容。',
    rect: '点击画布添加色块。',
    container: '点击画布放置格子容器；选中容器后点左侧图标，会自动放进空格。',
    line: '在画布上拖出线条；按住 Shift 保持水平或垂直。',
    image: '选择一张 PNG、JPG 或 WebP 图片放到画布上。',
  };
  els.statusMessage.textContent = messages[tool];
}

function canvasPoint(event) {
  const rect = els.wrap.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / state.zoom, y: (event.clientY - rect.top) / state.zoom };
}

function updateLine(layer, x1, y1, x2, y2) {
  layer.x = Math.min(x1, x2);
  layer.y = Math.min(y1, y2);
  layer.w = Math.max(1, Math.abs(x2 - x1));
  layer.h = Math.max(1, Math.abs(y2 - y1));
  layer.x1 = x1 - layer.x;
  layer.y1 = y1 - layer.y;
  layer.x2 = x2 - layer.x;
  layer.y2 = y2 - layer.y;
}

function emptySlotAt(container, point) {
  if (container?.role !== 'container') return -1;
  const spec = container.container || CONTAINER_DEFAULT;
  const cols = Math.max(1, Number(spec.cols) || 4);
  const rows = Math.max(1, Number(spec.rows) || 2);
  const used = new Set(state.doc.layers
    .filter(layer => layer.bindTo === container.id && layer.role === 'slot-item')
    .map(layer => Number(layer.bind?.slot)));
  for (let index = 0; index < cols * rows; index += 1) {
    if (used.has(index)) continue;
    const cell = containerSlotRect(container, index);
    if (point.x >= cell.x && point.x <= cell.x + cell.w && point.y >= cell.y && point.y <= cell.y + cell.h) return index;
  }
  return -1;
}

function onStagePointerDown(event) {
  if (!state.doc) return;
  if (state.tool === 'pan' || event.button === 1 || (state.spaceDown && event.button === 0)) {
    event.preventDefault();
    state.drag = {
      type: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      left: els.viewport.scrollLeft,
      top: els.viewport.scrollTop,
    };
    return;
  }
  if (event.button !== 0) return;
  const point = canvasPoint(event);
  const layerElement = event.target.closest('.guide-layer');
  if (state.tool === 'select') {
    if (!layerElement) {
      selectLayer(null);
      return;
    }
    const hit = state.doc.layers.find(item => item.id === layerElement.dataset.layerId);
    const layer = hostLayer(hit);
    if (!layer) return;
    if (layer.role === 'container' && state.tool === 'select') {
      const emptySlot = emptySlotAt(layer, point);
      if (emptySlot >= 0) {
        event.preventDefault();
        selectLayer(layer.id);
        openSlotPicker(layer, emptySlot);
        return;
      }
    }
    selectLayer(layer.id);
    if (layer.locked) return;
    const now = performance.now();
    const previous = state.lastStageTap;
    const isDoubleTap = previous
      && previous.hostId === layer.id
      && now - previous.time < 450
      && Math.hypot(point.x - previous.x, point.y - previous.y) < 12;
    state.lastStageTap = { hostId: layer.id, time: now, x: point.x, y: point.y };
    if (isDoubleTap && (layer.role === 'equipment' || layer.role === 'slot-item')) {
      event.preventDefault();
      state.drag = null;
      state.lastStageTap = null;
      openEquipmentDialog(layer);
      return;
    }
    event.preventDefault();
    state.drag = { type: 'move', layerId: layer.id, start: point, origin: { x: layer.x, y: layer.y }, moved: false };
    return;
  }
  event.preventDefault();
  if (state.tool === 'container') {
    createContainerAt(snapPoint(point));
    setTool('select');
    return;
  }
  if (state.tool === 'text') {
    const snapped = snapPoint(point);
    addLayer(createTextLayer('输入文字', { x: snapped.x, y: snapped.y, w: 720, h: 110, fontSize: 48 }), { focusText: true });
    setTool('select');
  } else if (state.tool === 'rect') {
    const snapped = snapPoint(point);
    addLayer(createRectLayer({ x: snapped.x, y: snapped.y, w: 420, h: 260 }));
    setTool('select');
  } else if (state.tool === 'line') {
    const layer = createLineLayer(point.x, point.y, point.x + 1, point.y + 1);
    state.doc.layers.push(layer);
    state.selectedId = layer.id;
    state.drag = { type: 'line', layerId: layer.id, start: point, moved: false };
    renderAll();
  } else if (state.tool === 'image') {
    if (state.previewMode) {
      toast('静态预览不支持上传，请使用真实编辑台', 'error');
      setTool('select');
      return;
    }
    state.pendingImagePoint = point;
    els.imageFile.click();
  }
}

function snapPoint(point) {
  if (!state.snap) return point;
  return { x: Math.round(point.x / GRID_SIZE) * GRID_SIZE, y: Math.round(point.y / GRID_SIZE) * GRID_SIZE };
}

function onHandlePointerDown(event) {
  const handle = event.target.closest('[data-handle]');
  const layer = selectedLayer();
  if (!handle || !layer || layer.locked || layer.rotation !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  state.drag = {
    type: 'resize', layerId: layer.id, handle: handle.dataset.handle,
    start: canvasPoint(event), origin: clone(layer), moved: false,
  };
}

function onPointerMove(event) {
  const drag = state.drag;
  if (!drag) return;
  event.preventDefault();
  if (drag.type === 'pan') {
    els.viewport.scrollLeft = drag.left - (event.clientX - drag.startX);
    els.viewport.scrollTop = drag.top - (event.clientY - drag.startY);
    return;
  }
  const point = canvasPoint(event);
  const layer = state.doc.layers.find(item => item.id === drag.layerId);
  if (!layer) return;
  const dx = point.x - drag.start.x;
  const dy = point.y - drag.start.y;
  if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
  if (drag.type === 'move') {
    const snap = state.snap && !event.altKey;
    layer.x = snap ? Math.round((drag.origin.x + dx) / GRID_SIZE) * GRID_SIZE : drag.origin.x + dx;
    layer.y = snap ? Math.round((drag.origin.y + dy) / GRID_SIZE) * GRID_SIZE : drag.origin.y + dy;
    syncBoundLayers(state.doc, layer.id);
  } else if (drag.type === 'resize') {
    let left = drag.origin.x;
    let top = drag.origin.y;
    let right = drag.origin.x + drag.origin.w;
    let bottom = drag.origin.y + drag.origin.h;
    if (drag.handle.includes('w')) left = Math.min(right - 20, drag.origin.x + dx);
    if (drag.handle.includes('e')) right = Math.max(left + 20, drag.origin.x + drag.origin.w + dx);
    if (drag.handle.includes('n')) top = Math.min(bottom - 20, drag.origin.y + dy);
    if (drag.handle.includes('s')) bottom = Math.max(top + 20, drag.origin.y + drag.origin.h + dy);
    if (state.snap && !event.altKey) {
      left = Math.round(left / GRID_SIZE) * GRID_SIZE;
      top = Math.round(top / GRID_SIZE) * GRID_SIZE;
      right = Math.round(right / GRID_SIZE) * GRID_SIZE;
      bottom = Math.round(bottom / GRID_SIZE) * GRID_SIZE;
    }
    let width = right - left;
    let height = bottom - top;
    if (event.shiftKey && drag.origin.w > 0 && drag.origin.h > 0) {
      const ratio = drag.origin.w / drag.origin.h;
      if (width / height > ratio) height = width / ratio;
      else width = height * ratio;
      if (drag.handle.includes('w')) left = right - width;
      if (drag.handle.includes('n')) top = bottom - height;
      right = left + width;
      bottom = top + height;
    }
    layer.x = left;
    layer.y = top;
    layer.w = width;
    layer.h = height;
    if (layer.type === 'line') {
      layer.x1 = drag.origin.x1 * width / drag.origin.w;
      layer.y1 = drag.origin.y1 * height / drag.origin.h;
      layer.x2 = drag.origin.x2 * width / drag.origin.w;
      layer.y2 = drag.origin.y2 * height / drag.origin.h;
    }
    syncBoundLayers(state.doc, layer.id);
  } else if (drag.type === 'line') {
    let x2 = point.x;
    let y2 = point.y;
    if (event.shiftKey) {
      if (Math.abs(x2 - drag.start.x) > Math.abs(y2 - drag.start.y)) y2 = drag.start.y;
      else x2 = drag.start.x;
    }
    updateLine(layer, drag.start.x, drag.start.y, x2, y2);
  }
  scheduleRender();
}

function onPointerUp() {
  const drag = state.drag;
  if (!drag) return;
  if (drag.type === 'pan') {
    state.drag = null;
    return;
  }
  const layer = state.doc.layers.find(item => item.id === drag.layerId);
  if (drag.type === 'line' && layer && Math.hypot(layer.x2 - layer.x1, layer.y2 - layer.y1) < 12) {
    state.doc.layers = state.doc.layers.filter(item => item.id !== layer.id);
    state.selectedId = null;
  } else if (drag.moved) {
    state.lastStageTap = null;
    pushHistory();
    markDirty();
  }
  state.drag = null;
  if (drag.type === 'line') setTool('select');
  renderAll();
}

function updateZoom() {
  els.wrap.classList.toggle('grid-on', state.grid);
  const canvas = state.doc?.canvas || { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  els.wrap.style.width = `${canvas.width}px`;
  els.wrap.style.height = `${canvas.height}px`;
  els.sizer.style.width = `${canvas.width * state.zoom}px`;
  els.sizer.style.height = `${canvas.height * state.zoom}px`;
  els.wrap.style.transform = `scale(${state.zoom})`;
  const percent = `${Math.round(state.zoom * 100)}%`;
  els.zoomLabel.textContent = percent;
  els.statusZoom.textContent = `缩放 ${percent}`;
  if (els.statusSize) els.statusSize.textContent = `${canvas.width} × ${canvas.height}`;
}

function fitCanvas() {
  const canvas = state.doc?.canvas || { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  const width = Math.max(320, els.viewport.clientWidth - 92);
  const height = Math.max(320, els.viewport.clientHeight - 92);
  state.zoom = Math.max(0.05, Math.min(1, width / canvas.width, height / canvas.height));
  state.fitMode = true;
  updateZoom();
}

function zoomBy(factor) {
  state.fitMode = false;
  state.zoom = Math.max(0.05, Math.min(2, state.zoom * factor));
  updateZoom();
}

/* ---------- 外部（AI/CLI）修改同步 ---------- */
function stopRemoteSync() {
  clearInterval(state.remoteTimer);
  state.remoteTimer = null;
}

function startRemoteSync() {
  stopRemoteSync();
  if (!state.localMode || state.previewMode || !state.guide) return;
  state.remoteTimer = setInterval(checkRemoteGuide, 3000);
}

async function checkRemoteGuide() {
  if (!state.guide || state.previewMode || document.hidden) return;
  if (state.syncing || state.savePromise || state.dirty || state.conflict || state.saveUnknown) return;
  const id = state.guide.id;
  state.syncing = true;
  try {
    const { guide } = await api.getGuide(id);
    if (state.guide?.id !== id) return;
    if (guide.version <= state.guide.version) return;
    state.guide = guide;
    state.doc = clone(guide.document);
    state.selectedId = null;
    state.history = [canonical(state.doc)];
    state.historyIndex = 0;
    state.dirty = false;
    state.revision = 0;
    renderAll();
    syncControls();
    setSaveState('已同步外部修改');
    toast(`已同步外部修改（v${guide.version}）`, 'success');
  } catch {
    // 轮询失败不打扰用户，下一次再试。
  } finally {
    state.syncing = false;
  }
}

async function saveDraft({ silent = false } = {}) {
  if (!state.guide || state.previewMode || state.conflict || state.saveBlocked) return false;
  if (!SLUG.test(state.guide.slug || '')) {
    state.saveBlocked = true;
    setSaveState('地址格式错误', 'error');
    return false;
  }
  if (state.savePromise) {
    const ongoing = await state.savePromise;
    if (!ongoing || state.conflict || state.saveUnknown || state.saveBlocked) return false;
    if (!state.dirty) return true;
  }
  clearTimeout(state.saveTimer);
  const revision = state.revision;
  const payload = {
    title: state.guide.title,
    description: state.guide.description,
    slug: state.guide.slug,
    document: state.doc,
    baseVersion: state.guide.version,
  };
  setSaveState('保存中…', 'saving');
  const promise = (async () => {
    try {
      const { guide } = await api.saveGuide(state.guide.id, payload);
      state.guide = guide;
      state.saveUnknown = false;
      state.saveBlocked = false;
      if (state.revision === revision) {
        state.doc = guide.document;
        state.dirty = false;
        setSaveState(state.localMode ? '已保存到文件' : guide.status === 'in_review' ? '待审核' : guide.hasUnpublished ? '有未发布修改' : '已保存');
      } else {
        state.dirty = true;
        setSaveState('有新修改');
      }
      if (!silent) toast('草稿已保存', 'success');
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'write_conflict') {
        state.conflict = true;
        state.dirty = true;
        els.conflictVersion.textContent = String(error.payload?.version || state.guide.version + 1);
        els.conflict.hidden = false;
        setSaveState('版本冲突', 'error');
        if (!silent) toast(errorMessage(error), 'error');
        return false;
      }
      if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) {
        state.saveUnknown = true;
        setSaveState('结果未知 · 点击核对', 'unknown');
      } else if (error instanceof ApiError && error.status === 401) {
        state.saveBlocked = true;
        setSaveState('请重新登录', 'error');
      } else {
        state.saveBlocked = true;
        setSaveState('保存失败', 'error');
      }
      if (!silent) toast(errorMessage(error), 'error');
      return false;
    }
  })();
  state.savePromise = promise;
  try {
    return await promise;
  } finally {
    if (state.savePromise === promise) state.savePromise = null;
    if (state.dirty && !state.conflict && !state.saveUnknown && !state.saveBlocked) scheduleSave(300);
  }
}

async function flushSave() {
  if (state.previewMode) return false;
  if (state.saveUnknown) {
    await reconcileSave();
    if (state.saveUnknown || state.conflict || state.saveBlocked) return false;
  }
  if (!state.dirty) return true;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const ok = await saveDraft({ silent: true });
    if (!ok || !state.dirty) return ok;
  }
  return false;
}

async function reconcileSave() {
  if (!state.guide) return;
  setSaveState('正在核对…', 'saving');
  try {
    const { guide } = await api.getGuide(state.guide.id);
    const sameDocument = canonical(guide.document) === canonical(state.doc);
    const sameMeta = guide.title === state.guide.title && guide.slug === state.guide.slug && guide.description === state.guide.description;
    if (guide.version === state.guide.version) {
      state.saveUnknown = false;
      state.saveBlocked = false;
      setSaveState('尚未保存');
      await saveDraft({ silent: true });
    } else if (sameDocument && sameMeta) {
      state.guide = guide;
      state.doc = guide.document;
      state.dirty = false;
      state.saveUnknown = false;
      state.saveBlocked = false;
      setSaveState('已保存');
      toast('已确认上一次保存成功', 'success');
    } else {
      state.conflict = true;
      els.conflictVersion.textContent = String(guide.version);
      els.conflict.hidden = false;
      setSaveState('版本冲突', 'error');
    }
  } catch (error) {
    state.saveUnknown = true;
    setSaveState('核对失败 · 点击重试', 'unknown');
    toast(errorMessage(error), 'error');
  }
}

function downloadDraftJson() {
  if (!state.guide || !state.doc) return;
  const blob = new Blob([JSON.stringify({
    title: state.guide.title, description: state.guide.description, slug: state.guide.slug, document: state.doc,
  }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${state.guide.title || '攻略草稿'}.guide-draft.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function submitGuide() {
  if (state.previewMode) return;
  if (!(await flushSave()) || state.conflict || state.saveUnknown) return;
  setBusy(els.submit, true, '提交中…');
  try {
    const { guide } = await api.submitGuide(state.guide.id, state.guide.version);
    state.guide = guide;
    state.dirty = false;
    setSaveState('待审核');
    toast('已提交审核', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
    if (error instanceof ApiError && error.code === 'write_conflict') await reconcileSave();
  } finally {
    setBusy(els.submit, false);
  }
}

async function publishGuide() {
  if (state.previewMode) return;
  if (!(await flushSave()) || state.conflict || state.saveUnknown) return;
  setBusy(els.publish, true, '发布中…');
  try {
    const { guide } = await api.publishGuide(state.guide.id, state.guide.version);
    state.guide = guide;
    state.dirty = false;
    setSaveState('已发布');
    toast('攻略已发布', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
    if (error instanceof ApiError && error.code === 'write_conflict') await reconcileSave();
  } finally {
    setBusy(els.publish, false);
  }
}

async function loadGuide(id) {
  const { guide } = await api.getGuide(id);
  if (guide.document?.sheet) {
    location.replace(`/sheet.html?id=${encodeURIComponent(id)}`);
    return;
  }
  state.guide = guide;
  state.doc = clone(guide.document);
  state.selectedId = null;
  state.history = [canonical(state.doc)];
  state.historyIndex = 0;
  state.dirty = false;
  state.revision = 0;
  state.conflict = false;
  state.saveUnknown = false;
  state.saveBlocked = false;
  els.conflict.hidden = true;
  syncControls();
  renderAll();
  setSaveState(state.localMode ? '已保存到文件' : guide.status === 'in_review' ? '待审核' : guide.hasUnpublished ? '有未发布修改' : '已保存');
  history.replaceState(null, '', `/editor.html?id=${encodeURIComponent(id)}`);
  startRemoteSync();
  requestAnimationFrame(fitCanvas);
}

async function createGuide(template) {
  const pending = state.pendingCreate?.template === template ? state.pendingCreate : null;
  if (state.pendingCreate && !pending) state.pendingCreate = null;
  const key = pending?.key || uid();
  const slug = pending?.slug || `guide-${crypto.randomUUID().slice(0, 8)}`;
  const documentValue = template === 'blank'
    ? createEmptyDocument()
    : template === 'portrait' ? createPortraitStarterDocument() : createStarterDocument();
  const body = { title: '未命名攻略', description: '', slug, document: documentValue };
  const templateButtons = ['#template-starter', '#template-blank', '#template-portrait'].map(selector => els.templateDialog.querySelector(selector));
  templateButtons.forEach(button => setBusy(button, true, '创建中…'));
  try {
    const { guide } = await api.createGuide(body, key);
    state.pendingCreate = null;
    if (els.templateDialog.open) els.templateDialog.close();
    await loadGuide(guide.id);
    toast('草稿已创建', 'success');
  } catch (error) {
    if (error instanceof ApiError && error.status >= 500) {
      state.pendingCreate = { key, slug, template };
      try {
        const { guides } = await api.listAdminGuides();
        const found = guides.find(item => item.slug === slug);
        if (found) {
          state.pendingCreate = null;
          if (els.templateDialog.open) els.templateDialog.close();
          await loadGuide(found.id);
          toast('已找回刚才创建的草稿', 'success');
          return;
        }
      } catch {
        // The original create result remains unknown; the next attempt reuses its key.
      }
    }
    toast(errorMessage(error), 'error');
  } finally {
    templateButtons.forEach(button => setBusy(button, false));
  }
}

function syncControls() {
  if (!state.guide || !state.doc) return;
  els.title.value = state.guide.title;
  els.docTitle.value = state.guide.title;
  els.slug.value = state.guide.slug;
  els.description.value = state.guide.description;
  els.canvasWidth.value = String(state.doc.canvas.width);
  els.canvasHeight.value = String(state.doc.canvas.height);
  els.canvasSize.value = state.doc.canvas.width === 2560 && state.doc.canvas.height === 1440
    ? 'landscape' : state.doc.canvas.width === 1440 && state.doc.canvas.height === 2560 ? 'portrait' : 'custom';
  els.statusSize.textContent = `${state.doc.canvas.width} × ${state.doc.canvas.height}`;
  els.bgColor.value = /^#[0-9a-f]{6}$/i.test(state.doc.background.color) ? state.doc.background.color : '#ffffff';
  els.bgFit.value = state.doc.background.fit;
  els.bgOverlay.value = String(state.doc.background.overlay);
  els.bgOverlayValue.textContent = `${Math.round(state.doc.background.overlay * 100)}%`;
  els.bgOverlayColor.value = /^#[0-9a-f]{6}$/i.test(state.doc.background.overlayColor) ? state.doc.background.overlayColor : '#000000';
  els.bgAssetState.textContent = state.previewMode
    ? '静态预览不可上传'
    : state.doc.background.assetId ? '已绑定背景图片' : '未上传';
  els.bgUpload.disabled = state.previewMode;
  els.publish.hidden = state.previewMode || state.localMode || !['reviewer', 'owner'].includes(state.session?.role);
}

const EQUIPMENT_PROFILE_STORAGE = 'guide-equipment-profiles-v1';

function profileFor(key, item = null) {
  const direct = state.equipmentProfiles.get(String(key));
  const stored = direct || state.equipmentProfileAliases.get(String(key));
  if (stored) {
    if (direct) return stored;
    return {
      ...stored,
      key: String(key),
      full: item?.title || stored.full,
      short: state.abbreviations[String(key)]?.short || item?.title || stored.short,
      aliasOf: stored.key,
    };
  }
  const abbreviation = state.abbreviations[String(key)] || {};
  return {
    key: String(key),
    full: abbreviation.full || item?.title || String(key),
    short: abbreviation.short || item?.title || String(key),
    source: '',
    priority: '',
    tags: [],
  };
}

function saveEquipmentProfile(profile) {
  state.equipmentProfiles.set(String(profile.key), profile);
  try {
    const local = {};
    for (const [key, value] of state.equipmentProfiles) {
      if (value && value.key) local[key] = value;
    }
    localStorage.setItem(EQUIPMENT_PROFILE_STORAGE, JSON.stringify(local));
  } catch { /* 隐私模式下 localStorage 可能失败，内存里仍然有效 */ }
}

async function loadEquipmentProfiles() {
  let profiles = {};
  try {
    const response = await fetch('/data/equipment-profiles.json', { credentials: 'same-origin' });
    if (response.ok) profiles = (await response.json()).profiles || {};
  } catch { profiles = {}; }
  try {
    const local = JSON.parse(localStorage.getItem(EQUIPMENT_PROFILE_STORAGE) || '{}');
    if (local && typeof local === 'object') profiles = { ...profiles, ...local };
  } catch { /* ignore broken local storage */ }
  state.equipmentProfiles = new Map(Object.entries(profiles));
  state.equipmentProfileAliases = new Map();
  for (const [key, profile] of state.equipmentProfiles) {
    for (const alias of profile.aliases || []) state.equipmentProfileAliases.set(String(alias), profile);
  }
}

function equipmentTags(host) {
  return Array.isArray(host.equipment?.tags) ? host.equipment.tags : [];
}

function tagLayerTitle(key) {
  return state.iconMap.get(key)?.title || key;
}

function createEquipmentTagLayers(host, tags) {
  const layers = [];
  let leftSlot = 0;
  let rightSlot = 0;
  for (const key of tags) {
    const side = key === 'tag-whitehair' ? 'left' : 'right';
    const slot = side === 'left' ? leftSlot++ : rightSlot++;
    const layer = createIconLayer(key, tagLayerTitle(key), {
      x: host.x + (side === 'left' ? -15 : host.w - 15),
      y: host.y - 15 + slot * 30,
      w: 30,
      h: 30,
    });
    layer.bindTo = host.id;
    layer.role = 'tag';
    layer.bind = { mode: 'tag', side, slot };
    layer.locked = true;
    layers.push(layer);
  }
  return layers;
}

function replaceHostTags(host, tags) {
  state.doc.layers = state.doc.layers.filter(layer => !(layer.bindTo === host.id && layer.role === 'tag'));
  const layers = createEquipmentTagLayers(host, tags);
  state.doc.layers.push(...layers);
  return layers;
}

function containerSlotRect(container, index) {
  const spec = container.container || CONTAINER_DEFAULT;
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

function syncContainerGeometry(container) {
  const spec = container.container || CONTAINER_DEFAULT;
  const cols = Math.max(1, Number(spec.cols) || 4);
  const rows = Math.max(1, Number(spec.rows) || 2);
  const slotW = Math.max(20, Number(spec.slotW) || 86);
  const slotH = Math.max(20, Number(spec.slotH) || 104);
  const gapX = Math.max(0, Number(spec.gapX ?? spec.gap) || 0);
  const gapY = Math.max(0, Number(spec.gapY ?? spec.gap) || 0);
  const padX = Math.max(0, Number(spec.padX ?? spec.pad) || 0);
  const padY = Math.max(0, Number(spec.padY ?? spec.pad) || 0);
  const nextW = padX * 2 + cols * slotW + (cols - 1) * gapX;
  const nextH = padY * 2 + rows * slotH + (rows - 1) * gapY;
  container.w = Math.max(container.w || 0, nextW);
  container.h = Math.max(container.h || 0, nextH);
  container.name = `容器 ${cols}×${rows}`.slice(0, 32);
  return container;
}

function createContainerAt(point) {
  const layer = createRectLayer({
    name: '容器 3×2',
    x: point.x,
    y: point.y,
    w: 400,
    h: 240,
    fill: 'rgba(255,255,255,.30)',
    stroke: '#5f7fce',
    strokeWidth: 2,
    radius: 14,
  });
  layer.role = 'container';
  layer.dashed = true;
  layer.container = { ...CONTAINER_DEFAULT };
  syncContainerGeometry(layer);
  state.doc.layers.push(layer);
  state.selectedId = layer.id;
  pushHistory();
  markDirty();
  renderAll();
  return layer;
}

function nextFreeSlot(container) {
  const used = new Set(state.doc.layers
    .filter(layer => layer.bindTo === container.id && layer.role === 'slot-item')
    .map(layer => Number(layer.bind?.slot)));
  const total = Math.max(1, (container.container?.cols || 4) * (container.container?.rows || 2));
  for (let index = 0; index < total; index += 1) if (!used.has(index)) return index;
  return -1;
}

function addEquipmentGroup(key, item, point, { container = null, slot = null } = {}) {
  const profile = profileFor(key, item);
  const size = container ? Math.max(30, Number(container.container?.itemSize) || 62) : 100;
  const nameW = container ? Math.max(60, Number(container.container?.slotW) || 86) : 145;
  const nameFs = container ? 13 : 17;
  let x = point?.x ?? state.doc.canvas.width / 2 - size / 2;
  let y = point?.y ?? state.doc.canvas.height / 2 - size / 2;
  if (container && Number.isFinite(slot)) {
    const cell = containerSlotRect(container, slot);
    x = cell.x + (cell.w - size) / 2;
    y = cell.y + (Number(container.container?.itemOffsetY) || 0);
  }
  const host = createIconLayer(key, profile.full, { x, y, w: size, h: size });
  host.role = container ? 'slot-item' : 'equipment';
  if (container && Number.isFinite(slot)) {
    host.bindTo = container.id;
    host.bind = { slot };
  }
  host.equipment = { ...profile, key: String(key), label: profile.short, full: profile.full, tags: [...(profile.tags || [])] };

  const border = profile.priority === '核'
    ? createIconLayer('priority-rainbow', '绝对核心彩虹框', { x: x - 7, y: y - 7, w: size + 14, h: size + 14, fit: 'fill' })
    : createRectLayer({
      name: '优先级边框',
      x: x - 4, y: y - 4, w: size + 8, h: size + 8,
      fill: 'transparent',
      stroke: PRIORITY_COLORS[profile.priority] || '#5f7fce',
      strokeWidth: 5,
      radius: 16,
    });
  border.bindTo = host.id;
  border.role = 'border';
  border.bind = { inset: profile.priority === '核' ? 7 : 4 };
  border.locked = true;

  const tags = createEquipmentTagLayers(host, profile.tags || []);
  const name = createTextLayer(profile.short, {
    x: x - (nameW - size) / 2, y: y + size + 5, w: nameW, h: 38,
    fontSize: nameFs, fontWeight: 800, color: '#0a2850', textAlign: 'center', lineHeight: 1.15,
    fontFamily: '"ZCOOL KuaiLe", "PingFang SC", "Hiragino Sans GB", sans-serif', name: '装备名称',
  });
  name.bindTo = host.id;
  name.role = 'name';
  name.bind = { mode: 'name', gap: 5 };
  name.locked = true;

  state.doc.layers.push(host, border, ...tags, name);
  state.selectedId = host.id;
  if (container) syncBoundLayers(state.doc, container.id);
  else syncBoundLayers(state.doc, host.id);
  pushHistory();
  markDirty();
  renderAll();
  return host;
}

function addCharacterGroup(key, item, container, slot) {
  const size = Math.max(30, Number(container.container?.itemSize) || 54);
  const cell = containerSlotRect(container, slot);
  const x = cell.x + (cell.w - size) / 2;
  const y = cell.y + (Number(container.container?.itemOffsetY) || 0);
  const label = item.title || item.label || '角色';
  const host = createIconLayer(key, label, { x, y, w: size, h: size });
  host.role = 'slot-item';
  host.bindTo = container.id;
  host.bind = { slot };
  const base = createRectLayer({
    name: '角色底', x: x - 3, y: y - 3, w: size + 6, h: size + 6,
    fill: '#ffffff', stroke: '#5f7fce', strokeWidth: 5, radius: 12,
  });
  base.bindTo = host.id;
  base.role = 'border';
  base.bind = { inset: 3 };
  base.locked = true;
  const name = createTextLayer(label, {
    x: x - 8, y: y + size + 3, w: 72, h: 24, fontSize: 16, fontWeight: 800,
    color: '#0a2850', textAlign: 'center', fontFamily: '"Smiley Sans", "PingFang SC", sans-serif', name: '角色名',
  });
  name.bindTo = host.id;
  name.role = 'name';
  name.bind = { mode: 'name', gap: 3 };
  name.locked = true;
  state.doc.layers.push(base, host, name);
  state.selectedId = host.id;
  syncBoundLayers(state.doc, container.id);
  pushHistory();
  markDirty();
  renderAll();
  return host;
}

function applyProfileToHost(host, profile) {
  host.iconKey = profile.key;
  host.name = profile.full;
  host.equipment = { ...profile, label: profile.short, tags: [...(profile.tags || [])] };
  const nameLayer = state.doc.layers.find(layer => layer.bindTo === host.id && layer.role === 'name');
  if (nameLayer) nameLayer.text = profile.short;
  replaceHostTags(host, profile.tags || []);
  syncBoundLayers(state.doc, host.id);
}

function addIcon(key, point) {
  const item = state.iconMap.get(key);
  if (!item) return;
  if (point) point = snapPoint(point);
  const selected = selectedLayer();
  if (!point && selected?.role === 'container' && ['weapon', 'passiveSkill', 'costume', 'pet', 'character'].includes(item.type)) {
    const slot = nextFreeSlot(selected);
    if (slot < 0) {
      toast('这个容器已经放满了，先加两格吧', 'error');
      return;
    }
    if (item.type === 'character') addCharacterGroup(key, item, selected, slot);
    else addEquipmentGroup(key, item, null, { container: selected, slot });
    return;
  }
  if (!point && selected?.type === 'image' && (!selected.bindTo || selected.role === 'slot-item')) {
    if (selected.role === 'equipment' && ['weapon', 'passiveSkill', 'costume'].includes(item.type)) {
      applyProfileToHost(selected, profileFor(key, item));
    } else {
      const display = state.abbreviations[key]?.short || String(item.title || key);
      selected.iconKey = key;
      selected.name = String(item.title || key).slice(0, 32);
      const nameLayer = state.doc.layers.find(layer => layer.bindTo === selected.id && layer.role === 'name');
      if (nameLayer) nameLayer.text = display;
    }
    pushHistory();
    markDirty();
    renderAll();
    toast(`已原位换成「${item.title}」`, 'success');
    return;
  }
  if (['weapon', 'passiveSkill', 'costume'].includes(item.type)) {
    addEquipmentGroup(key, item, point, {});
    return;
  }
  const offset = state.iconOffset;
  state.iconOffset = (state.iconOffset + 36) % 180;
  const layer = createIconLayer(key, item.title, {
    x: point?.x ?? state.doc.canvas.width / 2 - 90 + offset,
    y: point?.y ?? state.doc.canvas.height / 2 - 90 + offset,
    w: 180,
    h: 180,
  });
  addLayer(layer);
}

function renderIconResults() {
  const query = els.iconSearch.value.trim().toLowerCase();
  const type = els.iconType.value;
  const filtered = state.icons.filter(item => (!type || item.type === type) && (!query || item.search.toLowerCase().includes(query)));
  els.iconResults.replaceChildren();
  const visible = filtered.slice(0, 120);
  for (const item of visible) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-result';
    button.draggable = true;
    button.title = item.title;
    button.setAttribute('aria-label', `添加 ${item.title}`);
    const image = document.createElement('img');
    image.src = item.url;
    image.alt = '';
    image.loading = 'lazy';
    image.draggable = false;
    const name = document.createElement('span');
    name.textContent = item.title;
    button.append(image, name);
    button.addEventListener('dragstart', event => {
      event.dataTransfer.setData('application/x-guide-icon', item.key);
      event.dataTransfer.setData('text/plain', item.key);
      event.dataTransfer.effectAllowed = 'copy';
    });
    button.addEventListener('click', () => addIcon(item.key));
    els.iconResults.append(button);
  }
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'no-selection';
    empty.style.gridColumn = '1 / -1';
    empty.textContent = '没有匹配的图标。';
    els.iconResults.append(empty);
  }
  els.iconCount.textContent = query || type ? `${Math.min(filtered.length, 120)} / ${filtered.length}` : `${state.icons.length} 个图标`;
}

async function loadIcons() {
  els.iconCount.textContent = '正在读取图标库…';
  try {
    const response = await fetch('/data/icon-index.json', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('icon_index_unavailable');
    const items = await response.json();
    if (!Array.isArray(items)) throw new Error('icon_index_invalid');
    state.icons = items;
    try {
      const aliasResponse = await fetch('/__local/aliases', { credentials: 'same-origin' });
      if (aliasResponse.ok) {
        const aliasPayload = await aliasResponse.json();
        attachAliasesToSearch(items, aliasPayload.aliases);
      }
    } catch { /* 别名表可选；线上没有这个接口 */ }
    state.iconMap = new Map(items.map(item => [item.key, item]));
    try {
      const abbreviationResponse = await fetch('/data/equipment-abbreviations.json?v=2', { credentials: 'same-origin' });
      if (abbreviationResponse.ok) state.abbreviations = (await abbreviationResponse.json()).items || {};
    } catch { state.abbreviations = {}; }
    const labels = { weapon: '武器', passiveSkill: '徽章', costume: '服装', pet: '使魔', skin: '看板', character: '角色', link: 'Link', tag: '标签' };
    const counts = new Map();
    for (const item of items) counts.set(item.type, (counts.get(item.type) || 0) + 1);
    els.iconType.replaceChildren();
    const all = document.createElement('option');
    all.value = '';
    all.textContent = '全部类型';
    els.iconType.append(all);
    for (const [type, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
      const option = document.createElement('option');
      option.value = type;
      option.textContent = `${labels[type] || type || '其他'} (${count})`;
      els.iconType.append(option);
    }
    renderIconResults();
  } catch {
    els.iconCount.textContent = '图标库读取失败';
    els.iconResults.replaceChildren();
    const retry = document.createElement('button');
    retry.className = 'btn btn-small';
    retry.type = 'button';
    retry.textContent = '重试';
    retry.addEventListener('click', loadIcons);
    els.iconResults.append(retry);
  }
}

async function uploadBackground(file) {
  if (state.previewMode) return toast('静态预览不支持上传，请使用真实编辑台', 'error');
  if (!state.guide) return toast('请先创建或打开一份草稿', 'error');
  if (!file) return;
  setBusy(els.bgUpload, true, '上传中…');
  try {
    const asset = await uploadAsset(api, state.guide.id, file);
    state.doc.background.assetId = asset.id;
    state.doc.background.fit = els.bgFit.value;
    pushHistory();
    markDirty();
    renderStage();
    els.bgAssetState.textContent = `已绑定：${file.name}`;
    toast('背景已上传', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
  } finally {
    setBusy(els.bgUpload, false);
    els.bgFile.value = '';
  }
}

async function uploadImage(file, point) {
  if (state.previewMode) return toast('静态预览不支持上传，请使用真实编辑台', 'error');
  if (!state.guide) return toast('请先创建或打开一份草稿', 'error');
  if (!file) return;
  toast('正在上传图片…');
  try {
    const asset = await uploadAsset(api, state.guide.id, file);
    let width = 640;
    let height = 360;
    try {
      const image = new Image();
      image.src = asset.url;
      await image.decode();
      const scale = Math.min(1, 720 / image.naturalWidth, 480 / image.naturalHeight);
      width = Math.max(1, Math.round(image.naturalWidth * scale));
      height = Math.max(1, Math.round(image.naturalHeight * scale));
    } catch {
      // Keep a usable default box when the browser cannot inspect the uploaded image.
    }
    const layer = createUploadedImageLayer(asset.id, file.name, {
      x: point?.x ?? state.doc.canvas.width / 2 - width / 2,
      y: point?.y ?? state.doc.canvas.height / 2 - height / 2,
      w: width,
      h: height,
    });
    addLayer(layer);
    setTool('select');
    toast('图片已放到画布', 'success');
  } catch (error) {
    toast(errorMessage(error), 'error');
  } finally {
    els.imageFile.value = '';
    state.pendingImagePoint = null;
  }
}

function onPropertyInput(event) {
  const control = event.target.closest('[data-prop]');
  const layer = selectedLayer();
  if (!control || !layer) return;
  const prop = control.dataset.prop;
  let value;
  if (control.type === 'checkbox') value = control.checked;
  else if (control.type === 'number' || control.type === 'range') value = Number(control.value);
  else value = control.value;
  if (typeof value === 'number' && !Number.isFinite(value)) return;
  layer[prop] = value;
  if (['x', 'y', 'w', 'h', 'visible', 'rotation'].includes(prop)) syncBoundLayers(state.doc, layer.id);
  renderStage();
  renderSelection();
  if (prop === 'name') renderLayers();
  markDirty();
}

function onPropertyChange(event) {
  const control = event.target.closest('[data-prop]');
  const layer = selectedLayer();
  if (!control || !layer) return;
  if (control.type === 'number' && !Number.isFinite(Number(control.value))) {
    control.value = String(layer[control.dataset.prop]);
    return;
  }
  pushHistory();
  renderLayers();
}



function openSlotPicker(container, slot) {
  if (document.querySelector('.equipment-dialog')) return;
  const tags = state.icons.filter(item => item.type === 'tag');
  const kind = container.container?.kind || (container.name.includes('角色') ? 'character' : container.name.includes('使魔') ? 'pet' : 'equipment');
  const allowedTypes = kind === 'character' ? ['character'] : kind === 'pet' ? ['pet'] : ['weapon', 'passiveSkill', 'costume'];
  let selectedKey = '';
  let selectedPriority = '';
  const selectedTags = new Set();

  const dialog = document.createElement('dialog');
  dialog.className = 'template-dialog equipment-dialog slot-picker-dialog';
  const form = document.createElement('form');
  form.method = 'dialog';

  const heading = document.createElement('h2');
  heading.textContent = `添加装备 · 第 ${slot + 1} 格`;
  const hint = document.createElement('p');
  hint.textContent = '先选图标，再确认名称、池子和标签；装备会直接放进这个空槽位。';

  const search = document.createElement('input');
  search.className = 'input';
  search.placeholder = '搜索装备名称 / 全名';
  search.autocomplete = 'off';
  const grid = document.createElement('div');
  grid.className = 'icon-results equipment-dialog-grid slot-picker-grid';

  const head = document.createElement('div');
  head.className = 'equipment-dialog-head';
  const preview = document.createElement('img');
  preview.className = 'equipment-dialog-preview';
  preview.alt = '所选装备图标';
  preview.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="14" fill="#f3f7fd"/><path d="M24 68 42 42l16 16 10-10 14 20" fill="none" stroke="#9b94a8" stroke-width="5"/><text x="48" y="86" text-anchor="middle" font-size="10" fill="#7b8494">选择图标</text></svg>');
  const info = document.createElement('div');
  info.className = 'equipment-dialog-head-info';
  const fullLabel = document.createElement('span');
  fullLabel.className = 'field-label';
  fullLabel.textContent = '全名';
  const full = document.createElement('input');
  full.className = 'input';
  full.readOnly = true;
  full.placeholder = '选择图标后自动显示';
  info.append(fullLabel, full);
  head.append(preview, info);

  const nameField = document.createElement('label');
  nameField.className = 'field';
  nameField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '显示名称（简写）' }));
  const name = document.createElement('input');
  name.className = 'input';
  name.maxLength = 32;
  name.placeholder = '选择图标后自动显示';
  nameField.append(name);

  const sourceField = document.createElement('label');
  sourceField.className = 'field';
  sourceField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '所属池子' }));
  const source = document.createElement('select');
  source.className = 'select';
  for (const [value, label] of [
    ['', '不标池子'], ['A', 'A 公主·全神'], ['B', 'B 魔女限定'], ['C', 'C 绝版联动'],
    ['D', 'D 垃圾屋 / 共鸣屋'], ['E', 'E 琳琅屋'], ['F', 'F 空想'], ['G', 'G 魔法少女'],
  ]) source.append(new Option(label, value));
  sourceField.append(source);

  const tagField = document.createElement('div');
  tagField.className = 'field';
  tagField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '条件标签（可多选）' }));
  const tagOptions = document.createElement('div');
  tagOptions.className = 'equipment-tag-options';
  const boxes = new Map();
  for (const tag of tags) {
    const label = document.createElement('label');
    label.className = 'equipment-tag-choice';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = tag.key;
    input.addEventListener('change', () => {
      if (input.checked) selectedTags.add(tag.key);
      else selectedTags.delete(tag.key);
    });
    const thumb = document.createElement('img');
    thumb.src = tag.url || `/assets/icons/${tag.key}.webp`;
    thumb.alt = '';
    const text = document.createElement('span');
    text.textContent = tag.title || tag.key;
    label.append(input, thumb, text);
    boxes.set(tag.key, input);
    tagOptions.append(label);
  }
  tagField.append(tagOptions);

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-small btn-ghost';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => dialog.close());
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'btn btn-small btn-primary';
  add.textContent = '放进这个格子';
  add.disabled = true;

  const selectIcon = item => {
    selectedKey = String(item.key);
    const profile = profileFor(item.key, item);
    selectedPriority = profile.priority || '';
    preview.src = item.url || `/assets/icons/${encodeURIComponent(item.key)}.webp`;
    full.value = profile.full;
    name.value = profile.short;
    source.value = profile.source || '';
    selectedTags.clear();
    for (const key of profile.tags || []) selectedTags.add(key);
    for (const [key, box] of boxes) box.checked = selectedTags.has(key);
    add.disabled = false;
  };

  const renderGrid = () => {
    const query = search.value.trim().toLowerCase();
    const items = state.icons
      .filter(item => allowedTypes.includes(item.type))
      .filter(item => !query || `${item.title || ''} ${item.search || ''}`.toLowerCase().includes(query))
      .slice(0, 80);
    grid.replaceChildren();
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-result';
      button.title = item.title;
      const image = document.createElement('img');
      image.src = item.url;
      image.alt = '';
      image.loading = 'lazy';
      const caption = document.createElement('span');
      caption.textContent = item.title;
      button.append(image, caption);
      button.addEventListener('click', () => {
        selectIcon(item);
        grid.querySelectorAll('.icon-result.active').forEach(node => node.classList.remove('active'));
        button.classList.add('active');
      });
      grid.append(button);
    }
  };

  search.addEventListener('input', renderGrid);
  add.addEventListener('click', () => {
    const item = state.iconMap.get(selectedKey);
    if (!item) return;
    const host = kind === 'character'
      ? addCharacterGroup(selectedKey, item, container, slot)
      : addEquipmentGroup(selectedKey, item, null, { container, slot });
    const profile = {
      key: selectedKey,
      full: full.value.trim() || item.title,
      short: name.value.trim() || item.title,
      source: source.value,
      priority: selectedPriority,
      tags: tags.filter(tag => selectedTags.has(tag.key)).map(tag => tag.key),
    };
    host.name = profile.full;
    host.equipment = profile;
    const nameLayer = state.doc.layers.find(layer => layer.bindTo === host.id && layer.role === 'name');
    if (nameLayer) nameLayer.text = profile.short;
    replaceHostTags(host, profile.tags);
    syncBoundLayers(state.doc, container.id);
    saveEquipmentProfile(profile);
    pushHistory();
    markDirty();
    renderAll();
    dialog.close();
    toast(`已放入第 ${slot + 1} 格`, 'success');
  });

  actions.append(cancel, add);
  form.append(heading, hint, search, grid, head, nameField, sourceField, tagField, actions);
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  renderGrid();
  dialog.showModal();
  requestAnimationFrame(() => search.focus());
}

function openEquipmentDialog(host) {
  if (document.querySelector('.equipment-dialog')) return;
  selectLayer(host.id);
  const tags = state.icons.filter(item => item.type === 'tag');
  const nameLayer = state.doc.layers.find(layer => layer.bindTo === host.id && layer.role === 'name');
  const tagLayers = state.doc.layers.filter(layer => layer.bindTo === host.id && layer.role === 'tag');
  let pendingKey = String(host.iconKey || '');
  const pendingTags = new Set(tagLayers.map(layer => layer.iconKey).filter(Boolean));

  const dialog = document.createElement('dialog');
  dialog.className = 'template-dialog equipment-dialog';
  const form = document.createElement('form');
  form.method = 'dialog';

  const heading = document.createElement('h2');
  heading.textContent = '装备属性';
  const hint = document.createElement('p');
  hint.textContent = '双击装备随时打开；图标、简写、全名、池子和标签会一起更新。';

  const head = document.createElement('div');
  head.className = 'equipment-dialog-head';
  const preview = document.createElement('img');
  preview.className = 'equipment-dialog-preview';
  preview.alt = '当前装备图标';
  const headInfo = document.createElement('div');
  headInfo.className = 'equipment-dialog-head-info';
  const fullLabel = document.createElement('span');
  fullLabel.className = 'field-label';
  fullLabel.textContent = '全名';
  const fullInput = document.createElement('input');
  fullInput.className = 'input';
  fullInput.readOnly = true;
  headInfo.append(fullLabel, fullInput);
  head.append(preview, headInfo);

  const nameField = document.createElement('label');
  nameField.className = 'field';
  nameField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '显示名称（简写）' }));
  const nameInput = document.createElement('input');
  nameInput.className = 'input';
  nameInput.maxLength = 32;
  nameField.append(nameInput);

  const pickerButton = document.createElement('button');
  pickerButton.type = 'button';
  pickerButton.className = 'btn btn-small btn-ghost';
  pickerButton.textContent = '更换图标';
  const picker = document.createElement('div');
  picker.className = 'equipment-dialog-picker';
  picker.hidden = true;
  const pickerSearch = document.createElement('input');
  pickerSearch.className = 'input';
  pickerSearch.placeholder = '搜索装备名称 / 全名';
  pickerSearch.autocomplete = 'off';
  const pickerGrid = document.createElement('div');
  pickerGrid.className = 'icon-results equipment-dialog-grid';
  picker.append(pickerSearch, pickerGrid);

  const sourceField = document.createElement('label');
  sourceField.className = 'field';
  sourceField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '所属池子' }));
  const sourceSelect = document.createElement('select');
  sourceSelect.className = 'select';
  for (const [value, label] of [
    ['', '不标池子'], ['A', 'A 公主·全神'], ['B', 'B 魔女限定'], ['C', 'C 绝版联动'],
    ['D', 'D 垃圾屋 / 共鸣屋'], ['E', 'E 琳琅屋'], ['F', 'F 空想'], ['G', 'G 魔法少女'],
  ]) sourceSelect.append(new Option(label, value));
  sourceSelect.value = host.equipment?.source || '';
  sourceField.append(sourceSelect);

  const tagField = document.createElement('div');
  tagField.className = 'field';
  tagField.append(Object.assign(document.createElement('span'), { className: 'field-label', textContent: '条件标签（可多选，直接勾选）' }));
  const tagOptions = document.createElement('div');
  tagOptions.className = 'equipment-tag-options';
  const tagBoxes = new Map();
  for (const tag of tags) {
    const label = document.createElement('label');
    label.className = 'equipment-tag-choice';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = tag.key;
    input.checked = pendingTags.has(tag.key);
    input.addEventListener('change', () => {
      if (input.checked) pendingTags.add(tag.key);
      else pendingTags.delete(tag.key);
    });
    const thumb = document.createElement('img');
    thumb.src = tag.url || `/assets/icons/${tag.key}.webp`;
    thumb.alt = '';
    const text = document.createElement('span');
    text.textContent = tag.title || tag.key;
    label.append(input, thumb, text);
    tagBoxes.set(tag.key, input);
    tagOptions.append(label);
  }
  tagField.append(tagOptions);

  function iconData(key) {
    const item = state.iconMap.get(key);
    return {
      short: state.abbreviations[key]?.short || item?.title || key,
      full: state.abbreviations[key]?.full || item?.title || key,
      url: item?.url || `/assets/icons/${encodeURIComponent(key)}.webp`,
    };
  }

  function syncPreview() {
    const data = iconData(pendingKey);
    preview.src = data.url;
    preview.onerror = () => { preview.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="14" fill="#ece8e1"/><path d="M24 68 42 42l16 16 10-10 14 20" fill="none" stroke="#9b94a8" stroke-width="5"/></svg>'); };
    fullInput.value = data.full;
    if (document.activeElement !== nameInput) nameInput.value = data.short;
  }

  function renderPicker() {
    const query = pickerSearch.value.trim().toLowerCase();
    const items = state.icons
      .filter(item => allowedTypes.includes(item.type))
      .filter(item => !query || `${item.title || ''} ${item.search || ''}`.toLowerCase().includes(query))
      .slice(0, 80);
    pickerGrid.replaceChildren();
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-result';
      button.title = item.title;
      const image = document.createElement('img');
      image.src = item.url;
      image.alt = '';
      image.loading = 'lazy';
      const caption = document.createElement('span');
      caption.textContent = item.title;
      button.append(image, caption);
      button.addEventListener('click', () => {
        pendingKey = String(item.key);
        syncPreview();
        picker.hidden = true;
      });
      pickerGrid.append(button);
    }
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = '没有匹配的装备。';
      pickerGrid.append(empty);
    }
  }

  pickerButton.addEventListener('click', () => {
    picker.hidden = !picker.hidden;
    if (!picker.hidden) {
      renderPicker();
      requestAnimationFrame(() => pickerSearch.focus());
    }
  });
  pickerSearch.addEventListener('input', renderPicker);

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-small btn-ghost';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => dialog.close());
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.className = 'btn btn-small btn-primary';
  apply.textContent = '应用';
  apply.addEventListener('click', () => {
    const newName = nameInput.value.trim() || iconData(pendingKey).short;
    const newFull = iconData(pendingKey).full;
    host.iconKey = pendingKey;
    host.name = newFull.slice(0, 32);
    const newTags = tags.filter(tag => pendingTags.has(tag.key)).map(tag => tag.key);
    host.equipment = {
      ...(host.equipment || {}),
      key: pendingKey,
      label: newName.slice(0, 32),
      full: newFull,
      source: sourceSelect.value,
      tags: newTags,
    };
    if (nameLayer) nameLayer.text = newName.slice(0, 32);

    // 重新生成全部条件标签，保证多标签的左右位置和叠放顺序一致。
    state.doc.layers = state.doc.layers.filter(layer => !(layer.bindTo === host.id && layer.role === 'tag'));
    let leftSlot = 0;
    let rightSlot = 0;
    for (const tagKey of newTags) {
      const tagDef = tags.find(tag => tag.key === tagKey);
      const side = tagKey === 'tag-whitehair' ? 'left' : 'right';
      const slot = side === 'left' ? leftSlot++ : rightSlot++;
      const layer = createIconLayer(tagKey, tagDef?.title || '条件标签', {
        x: host.x + (side === 'left' ? -15 : host.w - 15),
        y: host.y - 15 + slot * 30,
        w: 30,
        h: 30,
      });
      layer.bindTo = host.id;
      layer.role = 'tag';
      layer.bind = { mode: 'tag', side, slot };
      layer.locked = true;
      state.doc.layers.push(layer);
    }
    syncBoundLayers(state.doc, host.id);
    saveEquipmentProfile(host.equipment);
    pushHistory();
    markDirty();
    renderAll();
    dialog.close();
    toast('装备属性已更新', 'success');
  });

  actions.append(pickerButton, cancel, apply);
  form.append(heading, hint, head, nameField, picker, sourceField, tagField, actions);
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  syncPreview();
  dialog.showModal();
  requestAnimationFrame(() => nameInput.focus());
}

function bindEvents() {
  $$('[data-icon]').forEach(element => { element.innerHTML = uiIcon(element.dataset.icon); });
  $$('[data-toggle-secret]').forEach(button => button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.toggleSecret);
    const label = button.querySelector('.secret-toggle-text');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    if (label) label.textContent = show ? '隐藏' : '显示';
    button.setAttribute('aria-label', show ? '隐藏' : '显示');
  }));
  els.authForm.addEventListener('submit', event => {
    event.preventDefault();
    submitAuth('login');
  });
  els.authRegisterBtn.addEventListener('click', () => submitAuth('register'));
  els.logout.addEventListener('click', async () => {
    setBusy(els.logout, true, '退出中…');
    try {
      await api.authLogout();
      location.href = '/';
    } catch (error) {
      toast(errorMessage(error), 'error');
      setBusy(els.logout, false);
    }
  });
  $$('[data-library-tab]').forEach(button => button.addEventListener('click', () => {
    $$('[data-library-tab]').forEach(item => item.classList.toggle('active', item === button));
    $('#icons-pane').hidden = button.dataset.libraryTab !== 'icons';
    $('#background-pane').hidden = button.dataset.libraryTab !== 'background';
    $('#document-pane').hidden = button.dataset.libraryTab !== 'document';
  }));
  $$('[data-right-tab]').forEach(button => button.addEventListener('click', () => {
    $$('[data-right-tab]').forEach(item => item.classList.toggle('active', item === button));
    $('#layers-pane').hidden = button.dataset.rightTab !== 'layers';
    $('#properties-pane').hidden = button.dataset.rightTab !== 'properties';
  }));
  $$('[data-tool]').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
  els.iconSearch.addEventListener('input', renderIconResults);
  els.iconType.addEventListener('change', renderIconResults);
  els.undo.addEventListener('click', undo);
  els.redo.addEventListener('click', redo);
  $('#duplicate-btn').addEventListener('click', duplicateLayer);
  $('#delete-btn').addEventListener('click', () => deleteLayer(state.selectedId));
  $('#zoom-in').addEventListener('click', () => zoomBy(1.2));
  $('#zoom-out').addEventListener('click', () => zoomBy(1 / 1.2));
  $('#zoom-fit').addEventListener('click', fitCanvas);
  $('#snap-btn').addEventListener('click', event => {
    state.snap = !state.snap;
    event.currentTarget.classList.toggle('active', state.snap);
  });
  els.refBtn.addEventListener('click', () => {
    if (!els.refOverlay.hidden) { hideReference(); return; }
    if (!els.refImage.getAttribute('src')) { els.refFile.click(); return; }
    els.refOverlay.hidden = false;
    els.refOverlay.style.opacity = String(els.refOpacity.value);
    els.refBtn.classList.add('active');
  });
  els.refBtn.addEventListener('dblclick', event => {
    event.preventDefault();
    clearReference();
  });
  els.refFile.addEventListener('change', () => {
    const file = els.refFile.files?.[0];
    if (!file) return;
    showReference(URL.createObjectURL(file));
  });
  els.refOpacity.addEventListener('input', () => {
    if (!els.refOverlay.hidden) els.refOverlay.style.opacity = String(els.refOpacity.value);
  });
  $('#grid-btn').addEventListener('click', event => {
    state.grid = !state.grid;
    els.wrap.classList.toggle('grid-on', state.grid);
    event.currentTarget.classList.toggle('active', state.grid);
    toast(state.grid ? '显示 20px 对齐网格' : '隐藏网格', 'success');
  });
  els.stageMount.addEventListener('pointerdown', onStagePointerDown);
  els.selection.addEventListener('pointerdown', onHandlePointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('resize', () => { if (state.fitMode) fitCanvas(); });
  els.properties.addEventListener('input', onPropertyInput);
  els.properties.addEventListener('change', onPropertyChange);

  els.title.addEventListener('input', () => {
    state.guide.title = els.title.value;
    els.docTitle.value = els.title.value;
    markDirty();
  });
  els.docTitle.addEventListener('input', () => {
    state.guide.title = els.docTitle.value;
    els.title.value = els.docTitle.value;
    markDirty();
  });
  els.slug.addEventListener('input', () => {
    state.guide.slug = els.slug.value;
    if (SLUG.test(state.guide.slug)) markDirty();
    else setSaveState('地址格式错误', 'error');
  });
  els.description.addEventListener('input', () => {
    state.guide.description = els.description.value;
    markDirty();
  });
  els.canvasSize.addEventListener('change', () => {
    if (els.canvasSize.value === 'landscape') {
      els.canvasWidth.value = '2560';
      els.canvasHeight.value = '1440';
    } else if (els.canvasSize.value === 'portrait') {
      els.canvasWidth.value = '1440';
      els.canvasHeight.value = '2560';
    }
  });
  els.applyCanvasSize.addEventListener('click', () => {
    const width = Number(els.canvasWidth.value);
    const height = Number(els.canvasHeight.value);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 640 || width > 4096 || height < 640 || height > 4096 || width * height > 16_777_216) {
      toast('画布尺寸需在 640–4096 之间，且总像素不超过 1677 万', 'error');
      return;
    }
    state.doc.canvas = { width, height };
    state.selectedId = null;
    pushHistory();
    markDirty();
    renderAll();
    syncControls();
    fitCanvas();
    toast(`画布已改为 ${width} × ${height}`, 'success');
  });
  $('#apply-template').addEventListener('click', () => {
    const background = clone(state.doc.background);
    state.doc = createStarterDocument({ title: state.guide.title });
    state.doc.background = background;
    state.selectedId = null;
    pushHistory();
    markDirty();
    renderAll();
    syncControls();
    fitCanvas();
    toast('已应用横版模板，可撤销', 'success');
  });
  $('#apply-portrait-template').addEventListener('click', () => {
    const background = clone(state.doc.background);
    state.doc = createPortraitStarterDocument({ title: state.guide.title });
    state.doc.background = background;
    state.selectedId = null;
    pushHistory();
    markDirty();
    renderAll();
    syncControls();
    fitCanvas();
    toast('已应用竖版模板，可撤销', 'success');
  });
  $('#new-blank').addEventListener('click', () => {
    const { width, height } = state.doc.canvas;
    state.doc = createEmptyDocument({ width, height });
    state.selectedId = null;
    pushHistory();
    markDirty();
    renderAll();
    syncControls();
    fitCanvas();
    toast('已清空，可撤销', 'success');
  });

  els.bgUpload.addEventListener('click', () => els.bgFile.click());
  els.bgFile.addEventListener('change', () => uploadBackground(els.bgFile.files[0]));
  els.bgClear.addEventListener('click', () => {
    state.doc.background.assetId = null;
    pushHistory();
    markDirty();
    renderStage();
    els.bgAssetState.textContent = '未上传';
  });
  const updateBackground = () => {
    state.doc.background.color = els.bgColor.value;
    state.doc.background.fit = els.bgFit.value;
    state.doc.background.overlay = Number(els.bgOverlay.value);
    state.doc.background.overlayColor = els.bgOverlayColor.value;
    els.bgOverlayValue.textContent = `${Math.round(state.doc.background.overlay * 100)}%`;
    renderStage();
    markDirty();
  };
  [els.bgColor, els.bgFit, els.bgOverlay, els.bgOverlayColor].forEach(control => {
    control.addEventListener('input', updateBackground);
    control.addEventListener('change', () => { updateBackground(); pushHistory(); });
  });

  els.imageFile.addEventListener('change', () => uploadImage(els.imageFile.files[0], state.pendingImagePoint));
  els.preview.addEventListener('click', () => {
    if (state.previewMode) {
      try {
        localStorage.setItem('guide-preview-document', JSON.stringify({ title: state.guide.title, version: state.guide.version, document: state.doc }));
      } catch {
        // The viewer falls back to its visible sample when local handoff is unavailable.
      }
      window.open('/guide.html?preview=1', '_blank', 'noopener');
    } else if (state.guide?.id) {
      window.open(`/guide.html?draft=${encodeURIComponent(state.guide.id)}`, '_blank', 'noopener');
    }
  });
  els.export.addEventListener('click', async () => {
    if (!state.doc) return;
    if (state.localMode) {
      setBusy(els.export, true, '生成中…');
      try {
        const saved = await flushSave();
        if (!saved) throw new Error('保存失败，无法在电脑端生成图片');
        const url = `/__local/export.png?id=${encodeURIComponent(state.guide.id)}&v=${state.guide.version}`;
        toast('正在由电脑生成 PNG，请稍等', 'success');
        window.location.href = url;
      } catch (error) {
        toast(errorMessage(error), 'error');
        setBusy(els.export, false);
      }
      return;
    }
    setBusy(els.export, true, '导出中…');
    try {
      await exportDocumentPng(state.doc, state.guide.title, state.guide.version);
      toast('PNG 已导出', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(els.export, false);
    }
  });
  els.submit.addEventListener('click', submitGuide);
  els.publish.addEventListener('click', publishGuide);

  els.viewport.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('application/x-guide-icon') || event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      els.dropHint.hidden = false;
    }
  });
  els.viewport.addEventListener('dragleave', event => {
    if (!els.viewport.contains(event.relatedTarget)) els.dropHint.hidden = true;
  });
  els.viewport.addEventListener('drop', event => {
    event.preventDefault();
    els.dropHint.hidden = true;
    const point = canvasPoint(event);
    const key = event.dataTransfer.getData('application/x-guide-icon');
    if (key) addIcon(key, point);
    else if (event.dataTransfer.files[0]) uploadImage(event.dataTransfer.files[0], point);
  });

  els.conflictCopy.addEventListener('click', downloadDraftJson);
  els.conflictReload.addEventListener('click', async () => {
    if (!confirm('读取最新版本会丢弃当前未保存的修改。建议先下载草稿 JSON。继续吗？')) return;
    state.conflict = false;
    els.conflict.hidden = true;
    await loadGuide(state.guide.id);
  });
  els.saveState.tabIndex = 0;
  els.saveState.setAttribute('role', 'button');
  els.saveState.addEventListener('click', () => { if (state.saveUnknown) reconcileSave(); });
  els.saveState.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && state.saveUnknown) {
      event.preventDefault();
      reconcileSave();
    }
  });

  $('#template-blank').addEventListener('click', () => createGuide('blank'));
  $('#template-starter').addEventListener('click', () => createGuide('starter'));
  $('#template-portrait').addEventListener('click', () => createGuide('portrait'));
  els.templateDialog.addEventListener('cancel', event => {
    if (!state.guide) {
      event.preventDefault();
      location.href = '/';
    }
  });

  window.addEventListener('keydown', event => {
    const target = event.target;
    const editing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (state.saveUnknown) reconcileSave();
      else saveDraft({ silent: false });
      return;
    }
    if (editing) return;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    } else if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
    } else if (mod && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      duplicateLayer();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (state.selectedId) {
        event.preventDefault();
        deleteLayer(state.selectedId);
      }
    } else if (event.key === 'Escape') {
      selectLayer(null);
      setTool('select');
    } else if (event.code === 'Space') {
      state.spaceDown = true;
      event.preventDefault();
    } else if (!mod && ['v', 'h', 't', 'r', 'c', 'l', 'i'].includes(event.key.toLowerCase())) {
      setTool({ v: 'select', h: 'pan', t: 'text', r: 'rect', c: 'container', l: 'line', i: 'image' }[event.key.toLowerCase()]);
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && state.selectedId) {
      const layer = selectedLayer();
      if (!layer || layer.locked) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      if (event.key === 'ArrowLeft') layer.x -= step;
      if (event.key === 'ArrowRight') layer.x += step;
      if (event.key === 'ArrowUp') layer.y -= step;
      if (event.key === 'ArrowDown') layer.y += step;
      pushHistory();
      markDirty();
      renderAll();
    }
  });
  window.addEventListener('keyup', event => {
    if (event.code === 'Space') state.spaceDown = false;
  });
  window.addEventListener('blur', () => { state.spaceDown = false; });
  window.addEventListener('pagehide', stopRemoteSync);
  window.addEventListener('beforeunload', event => {
    if (!state.previewMode && (state.dirty || state.saveUnknown || state.conflict)) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

function showAuthPanel() {
  els.studio.hidden = true;
  els.access.hidden = true;
  els.auth.hidden = false;
  els.authError.textContent = '';
  requestAnimationFrame(() => els.authUsername.focus());
}

function showAccessPanel({ heading, message, linkText = '返回攻略库', href = '/' }) {
  els.studio.hidden = true;
  els.auth.hidden = true;
  els.access.hidden = false;
  els.accessTitle.textContent = heading;
  els.accessMessage.textContent = message;
  els.accessHome.textContent = linkText;
  els.accessHome.href = href;
}

async function submitAuth(mode) {
  if (!els.authForm.reportValidity()) return;
  const body = {
    username: els.authUsername.value.trim(),
    password: els.authPassword.value,
    inviteCode: els.authInvite.value,
  };
  els.authError.textContent = '';
  setBusy(els.authLoginBtn, true, mode === 'register' ? '注册中…' : '登录中…');
  setBusy(els.authRegisterBtn, true, mode === 'register' ? '注册中…' : '登录中…');
  try {
    if (mode === 'register') await api.authRegister(body);
    else await api.authLogin(body);
    location.reload();
  } catch (error) {
    els.authError.textContent = errorMessage(error);
  } finally {
    setBusy(els.authLoginBtn, false);
    setBusy(els.authRegisterBtn, false);
  }
}

function initPreviewEditor() {
  state.session = { role: 'owner', displayName: '静态预览', user: { id: 'preview', name: '静态预览', picture: '' } };
  state.guide = {
    id: 'preview',
    title: '示例攻略（非正式内容）',
    description: '静态预览示例；拖拽、编辑和 PNG 导出可用，但不会保存或发布。',
    slug: 'sample-guide',
    version: 1,
    status: 'draft',
    hasUnpublished: true,
  };
  state.doc = createDemoDocument();
  state.history = [canonical(state.doc)];
  state.historyIndex = 0;
  state.selectedId = null;
  state.dirty = false;
  state.revision = 0;
  state.conflict = false;
  state.saveUnknown = false;
  state.saveBlocked = false;
  els.auth.hidden = true;
  els.access.hidden = true;
  els.conflict.hidden = true;
  els.studio.hidden = false;
  els.account.textContent = '静态预览';
  syncControls();
  renderAll();
  setSaveState('静态预览 · 不会保存');
  try { history.replaceState(null, '', '/editor.html?preview=1'); } catch { /* Keep the workbench URL when history access is restricted. */ }
  requestAnimationFrame(fitCanvas);
}

async function init() {
  bindEvents();
  initLocalBanner();
  loadIcons();
  loadEquipmentProfiles();
  if (PREVIEW) {
    initPreviewEditor();
    return;
  }
  try {
    try {
      const localResponse = await fetch('/__local/config', { credentials: 'same-origin' });
      if (localResponse.ok) {
        const localConfig = await localResponse.json();
        state.localMode = Boolean(localConfig.local);
      }
    } catch { /* 线上环境没有这个接口 */ }
    const session = await api.session();
    state.session = session;
    if (!session?.user) {
      showAuthPanel();
      return;
    }
    if (!session.role) {
      showAccessPanel({ heading: '没有编辑权限', message: '当前账号已登录，但角色不是编辑或审核。请联系站长调整。', linkText: '返回攻略库' });
      return;
    }
    els.auth.hidden = true;
    els.access.hidden = true;
    els.studio.hidden = false;
    els.account.textContent = `${session.displayName} · ${{ editor: '编辑', reviewer: '审核员', owner: '站长' }[session.role]}${state.localMode ? ' · 本地模式' : ''}`;
    els.publish.hidden = state.localMode || !['reviewer', 'owner'].includes(session.role);
    if (state.localMode) {
      els.submit.hidden = true;
      els.logout.hidden = true;
      const reviewLink = document.querySelector('.studio-topbar a[href="/review.html"]');
      if (reviewLink) { reviewLink.hidden = true; reviewLink.style.display = 'none'; }
    }
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (id) {
      try {
        await loadGuide(id);
      } catch (error) {
        showAccessPanel({ heading: '无法打开草稿', message: errorMessage(error), linkText: '返回攻略库', href: '/' });
      }
      return;
    }
    const template = params.get('new');
    if (template === 'blank' || template === 'starter' || template === 'portrait') await createGuide(template);
    else els.templateDialog.showModal();
    requestAnimationFrame(fitCanvas);
  } catch (error) {
    showAccessPanel({ heading: '编辑台暂时无法使用', message: errorMessage(error), linkText: '返回攻略库', href: '/' });
  }
}

init().catch(error => {
  console.error(error);
  showAccessPanel({
    heading: '编辑台加载失败',
    message: '页面脚本没有正常启动。请强制刷新；如果仍失败，请把控制台错误发来。',
    linkText: '刷新页面',
    href: location.href,
  });
});
