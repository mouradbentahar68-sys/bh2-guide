import { api, ApiError } from './api.js';
import { renderDocument, exportDocumentPng } from './render.js?v=12';
import { createDemoDocument } from './document.js?v=2';
import { initLocalBanner, formatDate, errorMessage, setBusy, toast } from './ui.js';

const params = new URLSearchParams(location.search);
const PREVIEW = params.get('preview') === '1';
const slug = params.get('slug');
const draftId = params.get('draft');
const mount = document.querySelector('#viewer-mount');
const title = document.querySelector('#viewer-title');
const meta = document.querySelector('#viewer-meta');
const download = document.querySelector('#download-btn');
const zoomLabel = document.querySelector('#zoom-label');
const zoomIn = document.querySelector('#zoom-in');
const zoomOut = document.querySelector('#zoom-out');
const zoomFit = document.querySelector('#zoom-fit');

let current = null;
let localMode = false;
let stage = null;
let wrapper = null;
let scaleMode = 'fit';
let manualScale = 1;
let pollTimer = null;
let refreshing = false;

function fitScale() {
  const canvas = current.document.canvas;
  const available = Math.max(240, mount.clientWidth - 24);
  return Math.min(1, available / canvas.width);
}

function layoutStage() {
  if (!stage) return;
  const canvas = current.document.canvas;
  const scale = scaleMode === 'fit' ? fitScale() : manualScale;
  wrapper.style.width = `${canvas.width * scale}px`;
  wrapper.style.height = `${canvas.height * scale}px`;
  stage.style.transform = `scale(${scale})`;
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

function setManual(factor) {
  const base = scaleMode === 'fit' ? fitScale() : manualScale;
  manualScale = Math.max(0.1, Math.min(3, base * factor));
  scaleMode = 'manual';
  layoutStage();
}

function metaText() {
  if (current.preview) return '静态预览 · 示例数据，不会保存或发布';
  if (current.draft) {
    return `草稿预览 · v${current.version} · ${formatDate(current.updatedAt)}${draftId ? ' · 实时' : ''}`;
  }
  return `已发布 · v${current.version} · ${formatDate(current.publishedAt)}`;
}

function renderCurrent() {
  title.textContent = current.title;
  meta.textContent = metaText();
  wrapper = document.createElement('div');
  wrapper.className = 'viewer-canvas';
  stage = renderDocument(current.document);
  wrapper.append(stage);
  mount.replaceChildren(wrapper);
  layoutStage();
}

async function reloadDraft() {
  if (!draftId || refreshing || document.hidden) return;
  refreshing = true;
  try {
    const { guide } = await api.getGuide(draftId);
    if (guide.version === current.version) return;
    current = {
      title: guide.title,
      version: guide.version,
      document: guide.document,
      draft: true,
      updatedAt: guide.updatedAt,
    };
    renderCurrent();
  } catch {
    // 轮询失败不打扰用户，下一次再试。
  } finally {
    refreshing = false;
  }
}

function startPolling() {
  if (!draftId || pollTimer) return;
  pollTimer = setInterval(reloadDraft, 3000);
}

async function init() {
  initLocalBanner();
  try {
    const local = await fetch('/__local/config', { credentials: 'same-origin' });
    if (local.ok) localMode = Boolean((await local.json()).local);
  } catch {
    localMode = false;
  }
  if (PREVIEW) {
    let preview = null;
    try {
      preview = JSON.parse(localStorage.getItem('guide-preview-document') || 'null');
      localStorage.removeItem('guide-preview-document');
    } catch {
      preview = null;
    }
    current = preview?.document
      ? { title: preview.title, version: preview.version || 1, document: preview.document, draft: false, preview: true }
      : { title: '示例攻略（非正式内容）', version: 1, document: createDemoDocument(), draft: false, preview: true, publishedAt: '2026-03-05T00:00:00Z' };
  } else {
    if (!slug && !draftId) throw new ApiError('not_found', 404);
    if (draftId) {
      const { guide } = await api.getGuide(draftId);
      if (guide.document?.sheet) {
        location.replace(`/sheet.html?id=${encodeURIComponent(draftId)}`);
        return;
      }
      current = { id: guide.id, title: guide.title, version: guide.version, document: guide.document, draft: true, updatedAt: guide.updatedAt };
    } else {
      const { guide } = await api.getPublished(slug);
      current = { ...guide, draft: false };
    }
  }
  renderCurrent();
  download.disabled = false;
  zoomIn.addEventListener('click', () => setManual(1.35));
  zoomOut.addEventListener('click', () => setManual(1 / 1.35));
  zoomFit.addEventListener('click', () => { scaleMode = 'fit'; layoutStage(); });
  window.addEventListener('resize', () => { if (scaleMode === 'fit') layoutStage(); });
  window.addEventListener('pagehide', () => clearInterval(pollTimer));
  download.addEventListener('click', async () => {
    const serverId = current.id || draftId;
    if (localMode && serverId) {
      setBusy(download, true, '电脑生成中…');
      toast('正在由电脑生成 PNG，请稍等', 'success');
      window.location.href = `/__local/export.png?id=${encodeURIComponent(serverId)}&v=${current.version}`;
      return;
    }
    setBusy(download, true, '正在导出…');
    try {
      await exportDocumentPng(current.document, current.title, current.version);
      toast('PNG 已导出', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(download, false);
    }
  });
  startPolling();
}

init().catch(error => {
  title.textContent = '无法打开攻略';
  meta.textContent = '';
  mount.replaceChildren();
  const empty = document.createElement('div');
  empty.className = 'empty-state';
  const heading = document.createElement('h2');
  heading.textContent = error instanceof ApiError && error.status === 401 ? '请先登录' : '攻略不存在或暂时无法读取';
  const message = document.createElement('p');
  message.textContent = errorMessage(error);
  const home = document.createElement('a');
  home.className = 'btn';
  home.href = '/';
  home.textContent = '返回攻略库';
  empty.append(heading, message, home);
  mount.append(empty);
});
