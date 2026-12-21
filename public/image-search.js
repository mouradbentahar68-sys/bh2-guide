const INDEX_URL = '/data/icon-vectors.json';
const TYPE_LABEL = { weapon: '武器', passiveSkill: '徽章', costume: '服装', pet: '使魔' };

const byId = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function iconKey(img) {
  const raw = String(img ?? '');
  if (!raw || raw === '0') return null;
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

function decodeVector(base64) {
  const binary = atob(base64);
  const vector = new Uint8Array(72);
  for (let i = 0; i < 72; i++) vector[i] = binary.charCodeAt(i);
  return vector;
}

function imageVector(img, sx, sy, sw, sh) {
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 9, 8);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 9, 8);
  const data = ctx.getImageData(0, 0, 9, 8).data;
  const vector = new Array(72);
  for (let i = 0; i < 72; i++) {
    const p = i * 4;
    vector[i] = Math.round(data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114);
  }
  return vector;
}

export function initImageSearch({ getItems, openDetail }) {
  const button = byId('image-search-btn');
  const dialog = byId('image-search-dialog');
  const close = byId('image-search-close');
  const pick = byId('image-search-pick');
  const fileInput = byId('image-search-file');
  const stage = byId('image-crop-stage');
  const canvas = byId('image-crop-canvas');
  const box = byId('image-crop-box');
  const run = byId('image-search-run');
  const status = byId('image-search-status');
  const emptyStatus = byId('image-search-empty-status');
  const results = byId('image-search-results');
  const empty = byId('image-search-empty');
  const crop = byId('image-search-crop');
  const pasteButton = byId('image-search-paste');
  const pickEmpty = byId('image-search-pick-empty');
  const dexPanel = byId('dex-panel');
  if (!button || !dialog || !canvas || !stage || !empty || !crop) return;

  let indexPromise = null;
  let index = null;
  let image = null;
  let imageUrl = '';
  let naturalWidth = 0;
  let naturalHeight = 0;
  let viewWidth = 0;
  let viewHeight = 0;
  let selection = null;
  let drag = null;

  function setStatus(text) {
    status.textContent = text || '';
    if (emptyStatus) emptyStatus.textContent = text || '';
  }

  function updateBox() {
    if (!selection || selection.w < 4) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.style.left = `${selection.x}px`;
    box.style.top = `${selection.y}px`;
    box.style.width = `${selection.w}px`;
    box.style.height = `${selection.h}px`;
  }

  function clearImage() {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = '';
    image = null;
    selection = null;
    drag = null;
    naturalWidth = naturalHeight = viewWidth = viewHeight = 0;
    canvas.width = 0;
    canvas.height = 0;
    canvas.style.width = '';
    canvas.style.height = '';
    box.hidden = true;
    results.innerHTML = '';
    empty.hidden = false;
    crop.hidden = true;
    setStatus('');
  }

  function draw() {
    if (!image) return;
    empty.hidden = true;
    crop.hidden = false;
    const available = Math.min(520, Math.max(220, (dialog.clientWidth || 620) - 40));
    const scale = Math.min(available / naturalWidth, 440 / naturalHeight, 3);
    viewWidth = Math.max(1, Math.round(naturalWidth * scale));
    viewHeight = Math.max(1, Math.round(naturalHeight * scale));
    canvas.width = viewWidth;
    canvas.height = viewHeight;
    canvas.style.width = `${viewWidth}px`;
    canvas.style.height = `${viewHeight}px`;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    ctx.drawImage(image, 0, 0, viewWidth, viewHeight);
    const square = Math.abs(naturalWidth - naturalHeight) / Math.max(naturalWidth, naturalHeight) < 0.02;
    selection = square ? { x: 0, y: 0, w: viewWidth, h: viewHeight } : null;
    updateBox();
    results.innerHTML = '';
    setStatus(square ? '直接搜索，或拖动重新框选' : '拖一个方框框住图标');
  }

  function loadFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      setStatus('请选择图片文件');
      return;
    }
    if (!dialog.open) dialog.showModal();
    clearImage();
    setStatus('读取中…');
    const url = URL.createObjectURL(file);
    imageUrl = url;
    const img = new Image();
    img.onload = () => {
      if (url !== imageUrl || !dialog.open) return;
      image = img;
      naturalWidth = img.naturalWidth;
      naturalHeight = img.naturalHeight;
      draw();
    };
    img.onerror = () => {
      if (url === imageUrl) setStatus('图片读取失败');
    };
    img.src = url;
  }

  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL)
        .then(response => {
          if (!response.ok) throw new Error(`icon index ${response.status}`);
          return response.json();
        })
        .then(data => {
          index = Object.entries(data).map(([key, vector]) => [key, decodeVector(vector)]);
          return index;
        })
        .catch(error => {
          indexPromise = null;
          throw error;
        });
    }
    return indexPromise;
  }

  function render(matches, bestDistance) {
    if (!matches.length) {
      results.innerHTML = '<div class="empty">没有匹配的装备</div>';
      setStatus('没找到，换个框再试');
      return;
    }
    results.innerHTML = matches.map(({ item }) => {
      const key = iconKey(item.img);
      const kind = item.baseType || TYPE_LABEL[item.type] || item.type;
      return `<button class="image-result" type="button" data-uid="${item.uid}">
        <img src="/icons/equips/${key}.png" alt="" loading="lazy">
        <span class="ir-main"><b>${esc(item.title)}</b><span>${item.rarity}★ · ${esc(kind)}</span></span>
      </button>`;
    }).join('');
    setStatus(bestDistance > 15000 ? '匹配度一般，建议框小一点再试' : `前 ${matches.length} 个候选`);
  }

  async function runSearch() {
    if (!image) {
      setStatus('先选一张图');
      return;
    }
    let rect = selection;
    if (!rect) {
      const square = Math.abs(naturalWidth - naturalHeight) / Math.max(naturalWidth, naturalHeight) < 0.02;
      if (square) rect = { x: 0, y: 0, w: viewWidth, h: viewHeight };
    }
    if (!rect || rect.w < 20) {
      setStatus('先框住图标');
      return;
    }
    const sx = rect.x * naturalWidth / viewWidth;
    const sy = rect.y * naturalHeight / viewHeight;
    const sw = rect.w * naturalWidth / viewWidth;
    const sh = rect.h * naturalHeight / viewHeight;
    const query = imageVector(image, sx + sw * 0.1, sy + sh * 0.1, sw * 0.8, sh * 0.8);
    setStatus('匹配中…');
    let vectors;
    try {
      vectors = await loadIndex();
    } catch {
      setStatus('图标索引加载失败，先跑 scripts/build-icon-vectors.py');
      return;
    }
    const scored = [];
    for (const [key, vector] of vectors) {
      let distance = 0;
      for (let i = 0; i < 72; i++) {
        const diff = vector[i] - query[i];
        distance += diff * diff;
      }
      scored.push([key, distance]);
    }
    scored.sort((a, b) => a[1] - b[1]);
    const byKey = new Map();
    for (const item of getItems()) {
      const key = iconKey(item.img);
      if (!key) continue;
      let list = byKey.get(key);
      if (!list) byKey.set(key, list = []);
      list.push(item);
    }
    const matches = [];
    for (const [key, distance] of scored) {
      const hits = byKey.get(key);
      if (!hits) continue;
      for (const item of hits) matches.push({ item, distance });
      if (matches.length >= 16) break;
    }
    matches.sort((a, b) => a.distance - b.distance || b.item.rarity - a.item.rarity || a.item.id - b.item.id);
    render(matches.slice(0, 10), scored[0]?.[1] ?? Infinity);
  }

  async function pasteFromClipboard() {
    setStatus('');
    try {
      if (!navigator.clipboard?.read) throw new Error('unsupported');
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(t => t.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        const ext = (type.split('/')[1] || 'png').replace('+xml', '');
        loadFile(new File([blob], `clipboard.${ext}`, { type }));
        return;
      }
      setStatus('剪贴板里没有图片');
    } catch {
      setStatus('读取剪贴板失败，直接按 ⌘V 粘贴，或选文件');
    }
  }

  stage.addEventListener('pointerdown', event => {
    if (!image) return;
    const rect = canvas.getBoundingClientRect();
    drag = {
      x: clamp(event.clientX - rect.left, 0, rect.width),
      y: clamp(event.clientY - rect.top, 0, rect.height),
      pointerId: event.pointerId,
    };
    try { stage.setPointerCapture(event.pointerId); } catch {}
    event.preventDefault();
  });

  stage.addEventListener('pointermove', event => {
    if (!drag) return;
    const rect = canvas.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    const y = clamp(event.clientY - rect.top, 0, rect.height);
    const dx = x - drag.x;
    const dy = y - drag.y;
    const side = Math.min(Math.abs(dx), Math.abs(dy));
    if (side < 6) {
      selection = null;
      updateBox();
      return;
    }
    selection = {
      x: dx >= 0 ? drag.x : drag.x - side,
      y: dy >= 0 ? drag.y : drag.y - side,
      w: side,
      h: side,
    };
    updateBox();
  });

  stage.addEventListener('pointerup', event => {
    if (!drag) return;
    drag = null;
    try { stage.releasePointerCapture(event.pointerId); } catch {}
    if (!selection || selection.w < 20) {
      selection = null;
      updateBox();
      setStatus('框太小，重新拖一个');
    } else {
      setStatus('');
    }
  });

  stage.addEventListener('pointercancel', () => {
    drag = null;
  });

  button.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
    clearImage();
  });
  pick.addEventListener('click', () => fileInput.click());
  pickEmpty.addEventListener('click', () => fileInput.click());
  pasteButton.addEventListener('click', pasteFromClipboard);
  run.addEventListener('click', runSearch);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', clearImage);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) loadFile(file);
  });
  results.addEventListener('click', event => {
    const target = event.target.closest('[data-uid]');
    if (!target) return;
    dialog.close();
    openDetail(Number(target.dataset.uid));
  });

  document.addEventListener('paste', event => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const direct = [...(clipboard.files || [])].find(f => f.type.startsWith('image/'));
    if (direct) {
      event.preventDefault();
      loadFile(direct);
      return;
    }
    for (const item of clipboard.items || []) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (!file) continue;
      event.preventDefault();
      loadFile(file);
      return;
    }
  });

  for (const zone of [dexPanel, button, dialog]) {
    if (!zone) continue;
    zone.addEventListener('dragover', event => event.preventDefault());
    zone.addEventListener('drop', event => {
      const file = [...(event.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      loadFile(file);
    });
  }
}
