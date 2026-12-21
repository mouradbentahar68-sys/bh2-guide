import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createFileRepository } from './file-repository.mjs';
import { createFileStorage } from './file-storage.mjs';
import { createOpsStore } from './ops-store.mjs';
import { application } from '../functions/routes.mjs';
import { applyOps } from '../web/assets/ops.js';
import { createIconLookup, withAliases } from '../web/assets/icon-lookup.js';
import { createDemoDocument, createStarterDocument } from '../web/assets/document.js';

class BackendError extends Error {
  constructor(code, status) {
    super(code);
    this.name = 'BackendError';
    this.code = code;
    this.status = status;
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../web/');
const DATA_DIR = process.env.GUIDE_DATA_DIR || path.join(HERE, '.data');
const DB_FILE = path.join(DATA_DIR, 'guides.json');
const ASSET_DIR = path.join(DATA_DIR, 'assets');
const OPS_FILE = path.join(DATA_DIR, 'ops-log.json');
const PORT = Number(process.env.PORT || 4280);
const HOST = process.env.GUIDE_HOST || '127.0.0.1';
const MAX_UPLOAD = 8 * 1024 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });
const fresh = !fs.existsSync(DB_FILE);

const repo = createFileRepository(BackendError, { file: DB_FILE });
const storage = createFileStorage(ASSET_DIR);
const opsStore = createOpsStore(OPS_FILE);

const ICON_INDEX_FILE = path.join(ROOT, 'data/icon-index.json');
const ALIAS_FILE = path.join(HERE, '../data/equip-aliases.json');
let iconIndex = [];
let iconLookup = createIconLookup([]);
let iconMtime = 0;

function refreshIconLookup(force = false) {
  const mtime = fs.statSync(ICON_INDEX_FILE).mtimeMs;
  if (!force && mtime === iconMtime) return;
  iconIndex = JSON.parse(fs.readFileSync(ICON_INDEX_FILE, 'utf8'));
  let aliasTable = {};
  try {
    aliasTable = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf8'))?.aliases || {};
  } catch { /* 别名表可选 */ }
  iconLookup = withAliases(createIconLookup(iconIndex), aliasTable);
  iconMtime = mtime;
}
refreshIconLookup(true);

const resolveIcon = name => {
  refreshIconLookup();
  return iconLookup.resolve(name);
};

const handle = application({
  repo, storage, BackendError, localMode: true,
  ops: { store: opsStore, applyOps, resolveIcon },
});

function errorResponse(error) {
  if (error instanceof BackendError) {
    return Response.json({ error: error.code, message: error.code }, { status: error.status, headers: { 'cache-control': 'no-store' } });
  }
  console.error('Local API error:', error?.stack || error?.message || 'unknown');
  return Response.json({ error: 'internal_error', message: 'internal_error' }, { status: 500, headers: { 'cache-control': 'no-store' } });
}

async function readBody(request, maxBytes = MAX_UPLOAD) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new BackendError('payload_too_large', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

function writeNode(response, status = 200, headers = {}, body = '') {
  response.writeHead(status, headers);
  response.end(body);
}

async function forward(request, response, result) {
  const body = Buffer.from(await result.arrayBuffer());
  response.writeHead(result.status, Object.fromEntries(result.headers.entries()));
  response.end(request.method === 'HEAD' ? undefined : body);
}

async function serveStatic(request, response, pathname) {
  let relative = decodeURIComponent(pathname);
  if (relative === '/') relative = '/index.html';
  const target = path.resolve(ROOT, `.${relative}`);
  if (!target.startsWith(ROOT + path.sep) && target !== ROOT) return writeNode(response, 403, { 'content-type': 'text/plain; charset=utf-8' }, 'Forbidden');
  let resolved = target;
  if (!path.extname(resolved) && fs.existsSync(`${resolved}.html`)) resolved += '.html';
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return writeNode(response, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not found');
  const data = fs.readFileSync(resolved);
  const type = MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
  const cache = ['.html', '.css', '.js', '.mjs', '.json'].includes(path.extname(resolved).toLowerCase()) ? 'no-cache' : 'public, max-age=3600';
  response.writeHead(200, { 'content-type': type, 'content-length': data.length, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  response.end(request.method === 'HEAD' ? undefined : data);
}

function renderPage(guide, title = 'render') {
  const payload = JSON.stringify(guide.document).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<link rel="stylesheet" href="/assets/app.css">
<style>html,body{margin:0;padding:0;background:#ffffff;overflow:hidden}#mount{width:${guide.document.canvas.width}px;height:${guide.document.canvas.height}px;overflow:hidden}</style>
</head><body><div id="mount"></div>
<script type="module">
import { renderDocument, waitForStageImages } from '/assets/render.js';
const guide = ${payload};
const stage = renderDocument(guide, { className: 'export-stage' });
stage.style.transform = 'none';
document.querySelector('#mount').append(stage);
await waitForStageImages(stage);
window.__guideReady = true;
document.title = 'ready';
</script></body></html>`;
}

const CHROME = process.env.GUIDE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function chromeScreenshot({ url, out, width, height, scale = 1 }) {
  return new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-export-profile-'));
    const chrome = spawn(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-proxy-server',
      '--run-all-compositor-stages-before-draw',
      `--force-device-scale-factor=${scale}`,
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      '--virtual-time-budget=20000',
      `--screenshot=${out}`,
      url,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    chrome.stderr.on('data', chunk => { stderr += chunk.toString(); });
    const timer = setTimeout(() => {
      chrome.kill('SIGKILL');
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
      reject(new Error('Chrome 导出超时'));
    }, 90000);
    chrome.on('error', error => {
      clearTimeout(timer);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
      reject(error);
    });
    chrome.on('close', code => {
      clearTimeout(timer);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
      if (code !== 0) return reject(new Error(`Chrome 导出失败（${code}）：${stderr.slice(0, 300)}`));
      if (!fs.existsSync(out)) return reject(new Error('Chrome 没有生成 PNG'));
      resolve();
    });
  });
}

function exportFilename(title, version) {
  return `${String(title || '攻略图').trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}-v${version}.png`;
}

async function seed() {
  const publishedId = crypto.randomUUID();
  await repo.createGuide({
    id: publishedId,
    slug: 'sample-guide',
    title: '示例攻略（非正式内容）',
    description: '本地演示：验证排版、预览和 PNG 导出，不是正式配装攻略。',
    document: createDemoDocument(),
    actor: '本地用户',
    idempotencyKey: crypto.randomUUID(),
    fingerprint: 'sample-published',
  });
  await repo.publishGuide(publishedId, 1, '本地用户');
  await repo.createGuide({
    id: crypto.randomUUID(),
    slug: 'local-draft',
    title: '新攻略草稿',
    description: '从横版三段式模板开始。',
    document: createStarterDocument({ title: '新攻略草稿', subtitle: '版本 / 日期 / 作者' }),
    actor: '本地用户',
    idempotencyKey: crypto.randomUUID(),
    fingerprint: 'sample-draft',
  });
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (pathname === '/__local/config') {
      if (request.method !== 'GET') return writeNode(response, 405);
      refreshIconLookup();
      const guides = await repo.listAdminGuides();
      const body = JSON.stringify({
        local: true, mode: 'file', dataDir: DATA_DIR, dbFile: DB_FILE,
        guideCount: guides.length, iconCount: iconIndex.length,
      });
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(body);
    }

    if (pathname === '/__local/render' && request.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const guide = /^[0-9a-f-]{36}$/i.test(id) ? await repo.getGuide(id) : null;
      if (!guide) return writeNode(response, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not found');
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(renderPage(guide, `render-${id.slice(0, 8)}`));
    }

    if (pathname === '/__local/export.png' && request.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const guide = /^[0-9a-f-]{36}$/i.test(id) ? await repo.getGuide(id) : null;
      if (!guide) return writeNode(response, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not found');
      const out = path.join(os.tmpdir(), `guide-export-${id}-${Date.now()}.png`);
      try {
        await chromeScreenshot({
          url: `http://127.0.0.1:${PORT}/__local/render?id=${encodeURIComponent(id)}`,
          out,
          width: guide.document.canvas.width,
          height: guide.document.canvas.height,
          scale: 2,
        });
        const data = fs.readFileSync(out);
        const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        const filename = exportFilename(guide.title, `${guide.version}-2x-server-${stamp}`);
        const ascii = `guide-${guide.slug || id}-v${guide.version}-2x-server-${stamp}.png`;
        response.writeHead(200, {
          'content-type': 'image/png',
          'content-length': data.length,
          'cache-control': 'no-store',
          'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        });
        response.end(data);
      } catch (error) {
        console.error('SERVER_EXPORT_ERROR', error);
        writeNode(response, 500, { 'content-type': 'text/plain; charset=utf-8' }, `导出失败：${error.message || error}`);
      } finally {
        try { fs.rmSync(out, { force: true }); } catch { /* ignore */ }
      }
      return;
    }

    if (pathname === '/__local/aliases' && request.method === 'GET') {
      let aliases = {};
      try { aliases = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf8'))?.aliases || {}; } catch { /* 可选 */ }
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(JSON.stringify({ aliases }));
    }

    if (pathname === '/__local/guides' && request.method === 'GET') {
      const guides = await repo.listAdminGuides();
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(JSON.stringify({ guides }));
    }

    const upload = pathname.match(/^\/functions\/v1\/app\/__local\/upload\/([0-9a-f-]{36})$/i);
    if (upload && request.method === 'PUT') {
      const asset = await repo.getAsset(upload[1]);
      if (!asset) return writeNode(response, 404);
      if (asset.status === 'ready') return writeNode(response, 409);
      const bytes = await readBody(request);
      const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (bytes.length !== asset.expected_size || contentType !== asset.expected_type) return writeNode(response, 422);
      await storage.upload(asset.object_path, bytes, { contentType });
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return response.end(JSON.stringify({ ok: true }));
    }

    const download = pathname.match(/^\/functions\/v1\/app\/__local\/download\/([0-9a-f-]{36})$/i);
    if (download && request.method === 'GET') {
      const asset = await repo.getAsset(download[1]);
      if (!asset || asset.status !== 'ready') return writeNode(response, 404);
      let file;
      try {
        file = await storage.download(asset.object_path);
      } catch {
        return writeNode(response, 404);
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      response.writeHead(200, { 'content-type': file.headers.get('content-type') || 'application/octet-stream', 'content-length': bytes.length, 'cache-control': 'private, max-age=300' });
      return response.end(bytes);
    }

    if (pathname.startsWith('/functions/v1/app')) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const init = { method: request.method, headers };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = Readable.toWeb(request);
        init.duplex = 'half';
      }
      const requestHost = request.headers.host || `${HOST}:${PORT}`;
      const webRequest = new Request(new URL(request.url, `http://${requestHost}`), init);
      const result = await handle({ request: webRequest, requestId: 'local' });
      return forward(request, response, result);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') return writeNode(response, 405);
    return serveStatic(request, response, pathname);
  } catch (error) {
    const result = errorResponse(error);
    return forward(request, response, result);
  }
});

if (fresh) await seed();
server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
  console.log(`Guide Studio local: http://${shown}:${PORT}/`);
  if (HOST === '0.0.0.0') {
    console.log(`监听所有网卡：手机用 http://<这台机器的 Tailscale IP>:${PORT}/`);
  }
  console.log(`本地模式 · 数据 ${DB_FILE} · PID ${process.pid}`);
});
