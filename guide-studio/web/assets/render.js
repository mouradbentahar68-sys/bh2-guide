const SVG_NS = 'http://www.w3.org/2000/svg';
const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="20" fill="#ece8e1"/><path d="M32 88 56 56l20 20 14-14 24 26" fill="none" stroke="#9b94a8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>');

const PNG_ICON_KEYS = new Set();
const SVG_ICON_KEYS = new Set(['familiar-binding-arrow']);
export function iconUrl(key) {
  // 大尺寸透明立绘在部分安卓浏览器的 SVG foreignObject 里用 WebP 会丢图，改走 PNG。
  const rawKey = String(key);
  if (/\.(png|webp|svg)$/i.test(rawKey)) return `/assets/icons/${encodeURIComponent(rawKey)}`;
  const ext = SVG_ICON_KEYS.has(rawKey) ? 'svg' : (PNG_ICON_KEYS.has(rawKey) || rawKey.startsWith('spirit-') ? 'png' : 'webp');
  const suffix = SVG_ICON_KEYS.has(rawKey) ? '?v=4' : '';
  return `/assets/icons/${encodeURIComponent(rawKey)}.${ext}${suffix}`;
}

export function assetUrl(id) {
  return `/functions/v1/app/api/assets/${encodeURIComponent(id)}`;
}

function imageElement(src, fit) {
  const image = document.createElement('img');
  image.draggable = false;
  image.alt = '';
  image.src = src;
  image.style.objectFit = fit;
  image.style.width = '100%';
  image.style.height = '100%';
  image.style.display = 'block';
  image.style.pointerEvents = 'none';
  image.addEventListener('error', () => {
    if (image.src.endsWith('.webp') && !image.dataset.triedPng) {
      image.dataset.triedPng = '1';
      image.src = image.src.slice(0, -5) + '.png';
      return;
    }
    if (image.src !== PLACEHOLDER) image.src = PLACEHOLDER;
  });
  return image;
}

function renderLine(layer, element) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('viewBox', `0 0 ${layer.w} ${layer.h}`);
  svg.style.overflow = 'visible';
  const defs = document.createElementNS(SVG_NS, 'defs');
  const markerId = `arrow-${layer.id.replace(/[^a-z0-9_-]/gi, '')}`;
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.setAttribute('id', markerId);
  marker.setAttribute('markerWidth', String(Math.max(12, layer.strokeWidth * 3)));
  marker.setAttribute('markerHeight', String(Math.max(12, layer.strokeWidth * 3)));
  marker.setAttribute('refX', String(Math.max(10, layer.strokeWidth * 2.4)));
  marker.setAttribute('refY', String(Math.max(6, layer.strokeWidth * 1.5)));
  marker.setAttribute('orient', 'auto');
  marker.setAttribute('markerUnits', 'userSpaceOnUse');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', `M0,0 L${Math.max(10, layer.strokeWidth * 2.8)},${Math.max(6, layer.strokeWidth * 1.5)} L0,${Math.max(12, layer.strokeWidth * 3)} Z`);
  path.setAttribute('fill', layer.stroke);
  marker.append(path);
  defs.append(marker);
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('x1', String(layer.x1));
  line.setAttribute('y1', String(layer.y1));
  line.setAttribute('x2', String(layer.x2));
  line.setAttribute('y2', String(layer.y2));
  line.setAttribute('stroke', layer.stroke);
  line.setAttribute('stroke-width', String(layer.strokeWidth));
  line.setAttribute('stroke-linecap', 'round');
  if (layer.arrowEnd) line.setAttribute('marker-end', `url(#${markerId})`);
  svg.append(defs, line);
  element.append(svg);
}

export function renderDocument(guide, { className = '' } = {}) {
  const stage = document.createElement('div');
  stage.className = `guide-stage ${className}`.trim();
  stage.style.width = `${guide.canvas.width}px`;
  stage.style.height = `${guide.canvas.height}px`;
  stage.style.backgroundColor = guide.background.color;
  stage.style.position = 'relative';
  stage.style.overflow = 'hidden';
  stage.style.isolation = 'isolate';

  if (guide.background.assetId) {
    const background = imageElement(assetUrl(guide.background.assetId), guide.background.fit);
    background.style.position = 'absolute';
    background.style.inset = '0';
    background.style.zIndex = '0';
    stage.append(background);
  }
  if (guide.background.overlay > 0) {
    const overlay = document.createElement('div');
    overlay.style.position = 'absolute';
    overlay.style.inset = '0';
    overlay.style.background = guide.background.overlayColor;
    overlay.style.opacity = String(guide.background.overlay);
    overlay.style.zIndex = '1';
    overlay.style.pointerEvents = 'none';
    stage.append(overlay);
  }

  guide.layers.forEach((layer, index) => {
    const element = document.createElement('div');
    element.className = 'guide-layer';
    element.dataset.layerId = layer.id;
    element.dataset.layerType = layer.type;
    element.style.position = 'absolute';
    element.style.left = `${layer.x}px`;
    element.style.top = `${layer.y}px`;
    element.style.width = `${layer.w}px`;
    element.style.height = `${layer.h}px`;
    element.style.transform = `rotate(${layer.rotation || 0}deg)${layer.skewX ? ` skewX(${layer.skewX}deg)` : ''}${layer.flipX ? ' scaleX(-1)' : ''}${layer.flipY ? ' scaleY(-1)' : ''}`;
    element.style.transformOrigin = 'center center';
    element.style.opacity = String(layer.opacity);
    element.style.display = layer.visible ? '' : 'none';
    element.style.zIndex = String(index + 2);

    if (layer.type === 'text') {
      element.style.color = layer.color;
      element.style.fontSize = `${layer.fontSize}px`;
      element.style.fontWeight = String(layer.fontWeight);
      element.style.fontFamily = layer.fontFamily;
      element.style.lineHeight = String(layer.lineHeight);
      element.style.textAlign = layer.textAlign;
      element.style.whiteSpace = 'pre-wrap';
      element.style.overflowWrap = 'break-word';
      if (layer.valign === 'middle') {
        element.style.display = 'flex';
        element.style.alignItems = 'center';
        element.style.justifyContent = layer.textAlign === 'center'
          ? 'center'
          : layer.textAlign === 'right' ? 'flex-end' : 'flex-start';
      }
      if (layer.autoHeight) {
        // 自适应高度：不裁切文字，layer.h 作为最小高度参考。
        element.style.height = 'auto';
        element.style.minHeight = `${layer.h}px`;
        element.style.overflow = 'visible';
      } else {
        element.style.overflow = 'hidden';
      }
      element.textContent = layer.text;
    } else if (layer.type === 'image') {
      element.append(imageElement(layer.iconKey ? iconUrl(layer.iconKey) : assetUrl(layer.assetId), layer.fit));
    } else if (layer.type === 'rect') {
      element.style.background = layer.fill;
      element.style.border = `${layer.strokeWidth}px ${layer.dashed ? 'dashed' : 'solid'} ${layer.stroke}`;
      element.style.borderRadius = `${layer.radius}px`;
      element.style.boxSizing = 'border-box';
    } else if (layer.type === 'line') {
      renderLine(layer, element);
    }
    stage.append(element);
  });
  return stage;
}

export async function waitForStageImages(stage) {
  const images = [...stage.querySelectorAll('img')];
  await Promise.all(images.map(async image => {
    try {
      if (!image.complete || !image.naturalWidth) {
        await new Promise(resolve => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
        });
      }
      // 即使 complete=true，手机端大图也可能只是下载完、还没有完成解码。
      if (typeof image.decode === 'function') await image.decode();
    } catch {
      // 单张图失败不应阻塞整张海报；保留其他图层。
    }
  }));
  await document.fonts?.ready;
  // 再等两帧，让浏览器把大图真正绘制到可克隆的层里。
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function safeFilename(value) {
  return String(value || '攻略图').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || '攻略图';
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read_failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 安卓 Chrome 的 foreignObject 对大尺寸透明 WebP/PNG 很容易漏图。
 * 导出前把这些大图标内联成 data URL，绕开图片重新请求和克隆。
 */
async function inlineLargeIconImages(stage) {
  const images = [...stage.querySelectorAll('img')].filter(img => {
    if (!/\/assets\/icons\//.test(img.src)) return false;
    return img.naturalWidth >= 300 && img.naturalHeight >= 300;
  });
  await Promise.all(images.map(async img => {
    try {
      const response = await fetch(img.src, { cache: 'force-cache', credentials: 'same-origin' });
      if (!response.ok) return;
      const blob = await response.blob();
      const dataUrl = await blobToDataUrl(blob);
      if (!dataUrl) return;
      img.src = dataUrl;
      if (typeof img.decode === 'function') await img.decode();
    } catch {
      // 保留原图；下面还会再等一次 decode。
    }
  }));
}

export async function exportDocumentPng(guide, title, version = '') {
  if (!window.htmlToImage?.toPng) throw new Error('export_unavailable');
  const holder = document.createElement('div');
  holder.style.position = 'fixed';
  holder.style.left = '-10000px';
  holder.style.top = '0';
  holder.style.width = `${guide.canvas.width}px`;
  holder.style.height = `${guide.canvas.height}px`;
  holder.style.pointerEvents = 'none';
  const stage = renderDocument(guide, { className: 'export-stage' });
  holder.append(stage);
  document.body.append(holder);
  try {
    await inlineLargeIconImages(stage);
    await waitForStageImages(stage);
    const dataUrl = await window.htmlToImage.toPng(stage, {
      pixelRatio: 2,
      width: guide.canvas.width,
      height: guide.canvas.height,
      // 不要再给每张图强制加时间戳：手机端会重新下载上百张图，
      // 容易在中途丢掉大图（例如官方立绘）。直接用已加载的同源缓存。
      cacheBust: false,
      style: { transform: 'none', left: '0', top: '0' },
    });
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${safeFilename(title)}${version ? `-v${version}` : ''}.png`;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    holder.remove();
  }
}

export function renderPreview(guide, width = 640) {
  const wrapper = document.createElement('div');
  wrapper.className = 'guide-preview';
  wrapper.style.width = `${width}px`;
  wrapper.style.height = `${Math.round(width * guide.canvas.height / guide.canvas.width)}px`;
  const stage = renderDocument(guide, { className: 'preview-stage' });
  stage.style.transform = `scale(${width / guide.canvas.width})`;
  stage.style.transformOrigin = 'top left';
  stage.style.pointerEvents = 'none';
  wrapper.append(stage);
  return wrapper;
}
