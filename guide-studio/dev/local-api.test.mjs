import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyDocument } from '../web/assets/document.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PORT = 4300 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-test-'));
let server;

async function startServer() {
  server = spawn(process.execPath, [path.join(ROOT, 'dev/server.mjs')], {
    env: { ...process.env, PORT: String(PORT), GUIDE_DATA_DIR: DATA_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 15000);
    server.stdout.on('data', chunk => {
      if (String(chunk).includes('Guide Studio local')) { clearTimeout(timer); resolve(); }
    });
    server.stderr.on('data', chunk => process.stderr.write(`[server] ${chunk}`));
    server.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited ${code}`)); });
  });
}

async function stopServer() {
  if (!server) return;
  server.kill('SIGTERM');
  await new Promise(resolve => server.once('exit', resolve));
  server = null;
}

async function api(pathname, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${BASE}${pathname}`, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function samplePngPath() {
  const equipPng = path.resolve(ROOT, '../public/icons/equips/001.png');
  if (fs.existsSync(equipPng)) return equipPng;
  return path.resolve(ROOT, 'templates/assets/frost-bg-portrait.png');
}

const apiPrefix = '/functions/v1/app';

test.before(startServer);
test.after(async () => {
  await stopServer();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

test('本地模式：无登录、数据落文件、列出全部草稿', async () => {
  const config = await api('/__local/config');
  assert.equal(config.status, 200);
  assert.equal(config.payload.local, true);
  assert.equal(config.payload.mode, 'file');

  const session = await api(`${apiPrefix}/api/session`);
  assert.equal(session.payload.user.name, '本地用户');
  assert.equal(session.payload.role, 'owner');

  const list = await api(`${apiPrefix}/api/guides`);
  assert.ok(list.payload.guides.length >= 2);
  assert.ok(list.payload.guides.every(guide => guide.document));
});

test('ops：新增、幂等重放、回滚、删除', async () => {
  const created = await api(`${apiPrefix}/api/admin/guides`, {
    method: 'POST',
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: { title: 'API 测试', description: '', slug: 'api-test', document: createEmptyDocument() },
  });
  assert.equal(created.status, 201);
  const id = created.payload.guide.id;

  const opsBody = { ops: [{ op: 'addText', text: '测试', x: 10, y: 10, opId: 'api-add-1' }] };
  const applied = await api(`${apiPrefix}/api/admin/guides/${id}/ops`, { method: 'POST', body: opsBody });
  assert.equal(applied.status, 200);
  assert.equal(applied.payload.version, 2);
  assert.equal(applied.payload.applied.length, 1);

  const replay = await api(`${apiPrefix}/api/admin/guides/${id}/ops`, { method: 'POST', body: opsBody });
  assert.equal(replay.payload.version, 2);
  assert.equal(replay.payload.applied.length, 0);
  assert.equal(replay.payload.results[0].skipped, true);

  const detail = await api(`${apiPrefix}/api/admin/guides/${id}`);
  assert.equal(detail.payload.guide.document.layers.length, 1);

  const undone = await api(`${apiPrefix}/api/admin/guides/${id}/ops/undo`, { method: 'POST', body: {} });
  assert.equal(undone.status, 200);
  assert.equal(undone.payload.version, 3);
  const afterUndo = await api(`${apiPrefix}/api/admin/guides/${id}`);
  assert.equal(afterUndo.payload.guide.document.layers.length, 0);

  const deleted = await api(`${apiPrefix}/api/admin/guides/${id}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal((await api(`${apiPrefix}/api/admin/guides/${id}`)).status, 404);
});

test('layout 全链路：上传背景、查图标、写入文档', async () => {
  const created = await api(`${apiPrefix}/api/admin/guides`, {
    method: 'POST',
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: { title: '布局测试', description: '', slug: 'layout-test', document: createEmptyDocument() },
  });
  const id = created.payload.guide.id;

  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'dev/guide-cli.mjs'), 'layout', 'data/examples/shuiping-master.json', '--guide', id], {
      cwd: ROOT,
      env: { ...process.env, GUIDE_URL: BASE },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('exit', code => {
      if (code !== 0) reject(new Error(`cli exit ${code}: ${stderr}`));
      else resolve(JSON.parse(stdout));
    });
  });

  assert.equal(result.template, 'star-rhythm-portrait');
  assert.ok(result.layers > 80);
  assert.equal(result.warnings.length, 0);
  assert.ok(result.assets.includes('templates/assets/frost-bg-portrait.png'));

  const detail = await api(`${apiPrefix}/api/admin/guides/${id}`);
  assert.ok(detail.payload.guide.document.background.assetId);
  assert.ok(detail.payload.guide.document.layers.length > 100);
  assert.ok(fs.existsSync(path.join(DATA_DIR, 'guides.json')));

  const portraitSource = samplePngPath();
  const portrait = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'dev/guide-cli.mjs'), 'portrait', id, '--file', portraitSource], {
      cwd: ROOT,
      env: { ...process.env, GUIDE_URL: BASE },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('exit', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(`portrait exit ${code}: ${stderr}`)));
  });
  assert.ok(portrait.assetId);
  const withPortrait = await api(`${apiPrefix}/api/admin/guides/${id}`);
  const layers = withPortrait.payload.guide.document.layers;
  assert.equal(layers[0].slotId, 'portrait');
  assert.equal(layers[0].assetId, portrait.assetId);
  assert.equal(layers.some(layer => layer.name === '立绘占位'), false);
});

test('layout-all：一个目录批量出文档', async () => {
  const dir = path.join(DATA_DIR, 'constellations');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['aries', 'taurus']) {
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ title: `测试 ${name}` }));
  }
  fs.copyFileSync(samplePngPath(), path.join(dir, 'aries.png'));
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'dev/guide-cli.mjs'), 'layout-all', dir], {
      cwd: ROOT,
      env: { ...process.env, GUIDE_URL: BASE },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('exit', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(`layout-all exit ${code}: ${stderr}`)));
  });
  assert.equal(result.count, 2);
  assert.equal(result.ok, 2);
  assert.equal(result.failed, 0);
  assert.ok(result.guides.every(item => item.id && item.version >= 1));
  const aries = result.guides.find(item => item.file === 'aries.json');
  assert.equal(aries.portrait, true);
  const detail = await api(`${apiPrefix}/api/admin/guides/${aries.id}`);
  assert.equal(detail.payload.guide.document.layers[0].slotId, 'portrait');
  assert.ok(detail.payload.guide.document.layers[0].assetId);
});
