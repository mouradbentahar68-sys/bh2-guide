#!/usr/bin/env node
/*
 * guide-cli.mjs — AI / 命令行调用本地攻略工坊的入口。
 *
 * 前置：本地服务器已启动
 *   PORT=4281 node guide-studio/dev/server.mjs
 *
 * 用法示例：
 *   node guide-studio/dev/guide-cli.mjs list
 *   node guide-studio/dev/guide-cli.mjs get <id|slug>
 *   node guide-studio/dev/guide-cli.mjs ops <id|slug> --file ops.json
 *   node guide-studio/dev/guide-cli.mjs ops <id|slug> --ops '[{"op":"addIcon","name":"水瓶","x":100,"y":100,"priority":1,"source":"A"}]'
 *   node guide-studio/dev/guide-cli.mjs undo <id|slug>
 *   node guide-studio/dev/guide-cli.mjs png <id|slug> --out out.png
 *   node guide-studio/dev/guide-cli.mjs new --title "标题" [--template portrait|landscape|blank]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createEmptyDocument, createStarterDocument, createPortraitStarterDocument, createUploadedImageLayer } from '../web/assets/document.js';
import { composeDocument, describeTemplate } from '../web/assets/template.js';
import { composeMasterTemplate, describeMasterTemplate } from '../web/assets/master-template.js';
import { createIconLookup, withAliases } from '../web/assets/icon-lookup.js';
import { validateMasterTemplate, validateGuideData } from '../web/assets/template-validate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.GUIDE_URL || `http://127.0.0.1:${process.env.PORT || 4280}`;
const CHROME = process.env.GUIDE_CHROME
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WEB = path.resolve(HERE, '../web');
const DEFAULT_TEMPLATE = path.resolve(HERE, '../templates/star-rhythm-portrait.json');

const MIME_BY_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function uploadFile(guideId, filePath) {
  const absolute = path.resolve(filePath);
  const bytes = fs.readFileSync(absolute);
  const contentType = MIME_BY_EXT[path.extname(absolute).toLowerCase()] || 'application/octet-stream';
  const intent = await api(`/api/admin/guides/${guideId}/assets`, {
    method: 'POST',
    body: { filename: path.basename(absolute), size: bytes.length, contentType },
  });
  const uploadUrl = String(intent.signedUrl || '').startsWith('http') ? intent.signedUrl : `${BASE}${intent.signedUrl}`;
  const response = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': contentType }, body: bytes });
  if (!response.ok) throw new Error(`上传失败：${path.basename(absolute)} HTTP ${response.status}`);
  const completed = await api(`/api/admin/assets/${intent.asset.id}/complete`, { method: 'POST', body: {} });
  return completed.asset.id;
}

function loadIconLookup() {
  const icons = JSON.parse(fs.readFileSync(path.join(WEB, 'data/icon-index.json'), 'utf8'));
  let aliases = {};
  try {
    aliases = JSON.parse(fs.readFileSync(path.resolve(HERE, '../data/equip-aliases.json'), 'utf8'))?.aliases || {};
  } catch { /* 可选 */ }
  return withAliases(createIconLookup(icons), aliases);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else { args[key] = next; index += 1; }
    } else {
      args._.push(token);
    }
  }
  return args;
}

const API_PREFIX = '/functions/v1/app';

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
    const error = new Error(payload.message || payload.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

async function resolveGuide(token) {
  if (!token) throw new Error('需要 guide id 或 slug');
  if (/^[0-9a-f-]{36}$/i.test(token)) return token;
  const { guides } = await api('/__local/guides');
  const match = guides.find(item => item.slug === token || item.id === token || item.title === token);
  if (!match) throw new Error(`找不到攻略：${token}`);
  return match.id;
}

function templateDocument(name) {
  if (name === 'portrait') return createPortraitStarterDocument({ title: '未命名攻略' });
  if (name === 'blank') return createEmptyDocument();
  return createStarterDocument({ title: '未命名攻略' });
}

function chromeScreenshot({ url, out, width, height }) {
  if (!fs.existsSync(CHROME)) throw new Error(`找不到 Chrome：${CHROME}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-chrome-'));
  const result = spawnSync(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--virtual-time-budget=15000',
    `--screenshot=${path.resolve(out)}`,
    url,
  ], { encoding: 'utf8', timeout: 90000 });
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  if (result.status !== 0) {
    throw new Error(`Chrome 截图失败（exit ${result.status}）：${(result.stderr || '').slice(0, 500)}`);
  }
  if (!fs.existsSync(out)) throw new Error('Chrome 没有生成截图文件');
  const buffer = fs.readFileSync(out);
  const widthPx = buffer.readUInt32BE(16);
  const heightPx = buffer.readUInt32BE(20);
  return { file: path.resolve(out), width: widthPx, height: heightPx, bytes: buffer.length };
}

async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const command = argv._[0];

  if (command === 'list') {
    const { guides } = await api('/__local/guides');
    return { guides: guides.map(item => ({ id: item.id, slug: item.slug, title: item.title, status: item.status, version: item.version, updatedAt: item.updatedAt })) };
  }

  if (command === 'get') {
    const id = await resolveGuide(argv._[1]);
    const { guide } = await api(`/api/admin/guides/${id}`);
    if (argv.summary) {
      return {
        id: guide.id, slug: guide.slug, title: guide.title, version: guide.version, status: guide.status,
        canvas: guide.document.canvas,
        layers: guide.document.layers.map((layer, index) => ({
          index, id: layer.id, type: layer.type, name: layer.name, role: layer.role || null,
          slotId: layer.slotId || null, bindTo: layer.bindTo || null,
          x: layer.x, y: layer.y, w: layer.w, h: layer.h,
          text: layer.type === 'text' ? layer.text : undefined,
          iconKey: layer.iconKey,
        })),
      };
    }
    return { guide };
  }

  if (command === 'slots') {
    const id = await resolveGuide(argv._[1]);
    const { guide } = await api(`/api/admin/guides/${id}`);
    const slots = guide.document.layers
      .filter(layer => layer.slotId)
      .map(layer => ({
        slotId: layer.slotId,
        id: layer.id,
        type: layer.type,
        name: layer.name,
        x: layer.x, y: layer.y, w: layer.w, h: layer.h,
        text: layer.type === 'text' ? layer.text : undefined,
        iconKey: layer.iconKey,
        bindTo: layer.bindTo || null,
        role: layer.role || null,
      }));
    return { id: guide.id, version: guide.version, count: slots.length, slots };
  }

  if (command === 'new') {
    const title = String(argv.title || '未命名攻略');
    const slug = String(argv.slug || `guide-${crypto.randomUUID().slice(0, 8)}`);
    const document = templateDocument(argv.template);
    const { guide } = await api('/api/admin/guides', {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: { title, description: String(argv.description || ''), slug, document },
    });
    return { id: guide.id, slug: guide.slug, title: guide.title, version: guide.version, url: `${BASE}/editor.html?id=${guide.id}` };
  }

  if (command === 'ops') {
    const id = await resolveGuide(argv._[1]);
    let raw = argv.ops;
    if (argv.file) raw = argv.file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(String(argv.file), 'utf8');
    if (!raw || raw === true) throw new Error('需要 --ops \'[...]\' 或 --file ops.json');
    let ops;
    try { ops = JSON.parse(String(raw)); } catch (error) { throw new Error(`ops JSON 解析失败：${error.message}`); }
    if (ops && !Array.isArray(ops) && Array.isArray(ops.ops)) ops = ops.ops;
    const body = { ops };
    if (argv['base-version']) body.baseVersion = Number(argv['base-version']);
    const result = await api(`/api/admin/guides/${id}/ops`, { method: 'POST', body });
    return {
      id: result.guide.id,
      version: result.version,
      applied: result.applied,
      undoDepth: result.undoDepth,
      results: result.results,
    };
  }

  if (command === 'portrait') {
    const id = await resolveGuide(argv._[1]);
    if (!argv.file || argv.file === true) throw new Error('需要 --file <图片路径>');
    const { guide } = await api(`/api/admin/guides/${id}`);
    const assetId = await uploadFile(id, String(argv.file));
    const document = JSON.parse(JSON.stringify(guide.document));
    const before = document.layers.length;
    document.layers = document.layers.filter(layer =>
      layer.role !== 'portrait-placeholder'
      && !['立绘占位', '立绘占位说明'].includes(layer.name));
    const layer = createUploadedImageLayer(assetId, '角色立绘', {
      x: Number(argv.x ?? 104), y: Number(argv.y ?? 104), w: Number(argv.w ?? 650), h: Number(argv.h ?? 610),
      fit: 'cover',
    });
    layer.slotId = 'portrait';
    document.layers.unshift(layer);
    const saved = await api(`/api/admin/guides/${id}`, {
      method: 'PUT',
      body: {
        title: guide.title, description: guide.description, slug: guide.slug,
        baseVersion: guide.version, document,
      },
    });
    return {
      id: saved.guide.id, version: saved.guide.version,
      assetId, layerId: layer.id,
      removedPlaceholders: before - document.layers.length + 1,
      url: `${BASE}/editor.html?id=${saved.guide.id}`,
    };
  }

  if (command === 'undo') {
    const id = await resolveGuide(argv._[1]);
    const body = {};
    if (argv['base-version']) body.baseVersion = Number(argv['base-version']);
    const result = await api(`/api/admin/guides/${id}/ops/undo`, { method: 'POST', body });
    return { id: result.guide.id, version: result.version, restoredFromVersion: result.restoredFromVersion, undoDepth: result.undoDepth };
  }

  if (command === 'history') {
    const id = await resolveGuide(argv._[1]);
    const { history } = await api(`/api/admin/guides/${id}/ops`);
    return history;
  }

  if (command === 'png') {
    const id = await resolveGuide(argv._[1]);
    const { guide } = await api(`/api/admin/guides/${id}`);
    const out = path.resolve(String(argv.out || path.join(HERE, '.tmp', `${guide.slug || guide.id}.png`)));
    const shot = chromeScreenshot({
      url: `${BASE}/__local/render?id=${id}`,
      out,
      width: guide.document.canvas.width,
      height: guide.document.canvas.height,
    });
    return { ...shot, expected: { width: guide.document.canvas.width, height: guide.document.canvas.height }, guide: { id: guide.id, title: guide.title, version: guide.version } };
  }

  if (command === 'describe-template') {
    const templatePath = argv._[1] ? path.resolve(String(argv._[1])) : DEFAULT_TEMPLATE;
    const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
    const describe = Array.isArray(template.elements) ? describeMasterTemplate(template) : describeTemplate(template);
    return { path: templatePath, template: describe };
  }

  if (command === 'validate-template') {
    const templatePath = argv._[1] ? path.resolve(String(argv._[1])) : DEFAULT_TEMPLATE;
    const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
    return { path: templatePath, ...(Array.isArray(template.elements) ? validateMasterTemplate(template) : { ok: true, errors: [], warnings: ['section 模式模板暂不做元素校验'] }) };
  }

  if (command === 'validate-data') {
    const dataPath = argv._[1];
    if (!dataPath) throw new Error('需要数据文件：validate-data <data.json>');
    const data = JSON.parse(fs.readFileSync(path.resolve(String(dataPath)), 'utf8'));
    return { path: path.resolve(String(dataPath)), ...validateGuideData(data) };
  }

  if (command === 'layout') {
    const dataPath = argv._[1];
    if (!dataPath) throw new Error('需要数据文件：layout <data.json> [--guide id] [--template path] [--png]');
    const data = JSON.parse(fs.readFileSync(path.resolve(String(dataPath)), 'utf8'));
    if (argv.portrait) data.portrait = path.resolve(String(argv.portrait));
    const templatePath = argv.template ? path.resolve(String(argv.template)) : DEFAULT_TEMPLATE;
    if (!fs.existsSync(templatePath)) throw new Error(`找不到母版：${templatePath}`);
    const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
    const dataCheck = validateGuideData(data);
    if (!dataCheck.ok) {
      const summary = dataCheck.errors.slice(0, 5).map(item => `${item.path}: ${item.message}`).join('; ');
      throw new Error(`数据校验失败（${dataCheck.errors.length} 项）：${summary}`);
    }
    const templateCheck = Array.isArray(template.elements) ? validateMasterTemplate(template) : { ok: true, errors: [], warnings: [] };
    if (!templateCheck.ok) {
      const summary = templateCheck.errors.slice(0, 5).map(item => `${item.kind || 'template'}#${item.index}: ${item.message}`).join('; ');
      throw new Error(`母版校验失败（${templateCheck.errors.length} 项）：${summary}`);
    }
    const lookup = loadIconLookup();

    if (argv['dry-run']) {
      const composed = Array.isArray(template.elements)
        ? composeMasterTemplate(template, data, { resolveIcon: lookup.resolve, assetIds: {} })
        : composeDocument(template, data, { resolveIcon: lookup.resolve });
      return {
        dryRun: true,
        template: template.id,
        layers: composed.document.layers.length,
        slots: composed.slots.length,
        warnings: composed.warnings,
        dataWarnings: [...dataCheck.warnings, ...templateCheck.warnings],
        wouldUpload: template.background?.image ? [template.background.image] : [],
      };
    }

    let guide;
    if (argv.guide) {
      const id = await resolveGuide(String(argv.guide));
      guide = (await api(`/api/admin/guides/${id}`)).guide;
    } else {
      const slug = String(argv.slug || `guide-${crypto.randomUUID().slice(0, 8)}`);
      guide = (await api('/api/admin/guides', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: { title: data.title || '未命名攻略', description: '', slug, document: createEmptyDocument() },
      })).guide;
    }

    // 上传母版背景与角色立绘（如果配置了本地文件）。
    const assetIds = {};
    const assetJobs = [];
    if (template.background?.image && !/^https?:/.test(template.background.image)) {
      const filePath = path.resolve(path.dirname(templatePath), '..', template.background.image);
      if (fs.existsSync(filePath)) assetJobs.push({ key: template.background.image, filePath });
    }
    if (data.portrait && !/^https?:/.test(data.portrait)) {
      const filePath = path.resolve(path.dirname(path.resolve(String(dataPath))), data.portrait);
      if (fs.existsSync(filePath)) assetJobs.push({ key: data.portrait, filePath });
    }
    for (const job of assetJobs) {
      try {
        assetIds[job.key] = await uploadFile(guide.id, job.filePath);
      } catch (error) {
        process.stderr.write(`[warn] 资源上传失败 ${job.filePath}: ${error.message}\n`);
      }
    }

    const composed = Array.isArray(template.elements)
      ? composeMasterTemplate(template, data, { resolveIcon: lookup.resolve, assetIds })
      : composeDocument(template, data, { resolveIcon: lookup.resolve });
    const document = composed.document;

    const saved = await api(`/api/admin/guides/${guide.id}`, {
      method: 'PUT',
      body: {
        title: data.title || guide.title,
        description: guide.description || '',
        slug: guide.slug,
        baseVersion: guide.version,
        document,
      },
    });

    const result = {
      id: saved.guide.id,
      version: saved.guide.version,
      template: template.id,
      layers: document.layers.length,
      slots: composed.slots.length,
      assets: Object.keys(assetIds),
      warnings: composed.warnings,
      dataWarnings: [...dataCheck.warnings, ...templateCheck.warnings],
      url: `${BASE}/editor.html?id=${saved.guide.id}`,
    };
    if (argv.png) {
      const out = path.resolve(String(argv.out || path.join(HERE, '.tmp', `${saved.guide.slug}.png`)));
      result.png = chromeScreenshot({
        url: `${BASE}/__local/render?id=${saved.guide.id}`,
        out,
        width: document.canvas.width,
        height: document.canvas.height,
      });
    }
    return result;
  }

  if (command === 'delete') {
    const id = await resolveGuide(argv._[1]);
    if (!argv.yes) throw new Error('删除前请加 --yes 确认');
    return await api(`/api/admin/guides/${id}`, { method: 'DELETE' });
  }

  if (command === 'layout-all') {
    const dir = path.resolve(String(argv._[1] || path.join(HERE, '../data/constellations')));
    if (!fs.existsSync(dir)) throw new Error(`目录不存在：${dir}`);
    const files = fs.readdirSync(dir).filter(name => name.endsWith('.json') && !name.startsWith('.')).sort();
    if (files.length === 0) throw new Error(`目录里没有 JSON：${dir}`);
    const outDir = argv['out-dir'] ? path.resolve(String(argv['out-dir'])) : null;
    if (outDir) fs.mkdirSync(outDir, { recursive: true });
    const guides = [];
    for (const file of files) {
      const full = path.join(dir, file);
      const childArgs = [fileURLToPath(import.meta.url), 'layout', full, '--template', argv.template ? String(argv.template) : DEFAULT_TEMPLATE];
      // 同名的 aries.png / aries.jpg 自动当这一份数据的立绘。
      const stem = path.basename(file, '.json');
      const portrait = ['png', 'jpg', 'jpeg', 'webp']
        .map(extension => path.join(dir, `${stem}.${extension}`))
        .find(candidate => fs.existsSync(candidate));
      if (portrait) childArgs.push('--portrait', portrait);
      if (argv.png) {
        const out = outDir ? path.join(outDir, `${path.basename(file, '.json')}.png`) : path.join(HERE, '.tmp', `${path.basename(file, '.json')}.png`);
        childArgs.push('--png', '--out', out);
      }
      const child = spawnSync(process.execPath, childArgs, { encoding: 'utf8', env: process.env, timeout: 180000 });
      if (child.status !== 0) {
        guides.push({ file, ok: false, error: (child.stderr || '').slice(0, 500) });
        continue;
      }
      const parsed = JSON.parse(child.stdout);
      guides.push({ file, ok: true, id: parsed.id, version: parsed.version, portrait: Boolean(portrait), warnings: parsed.warnings, png: parsed.png?.file });
    }
    return {
      dir,
      count: guides.length,
      ok: guides.filter(item => item.ok).length,
      failed: guides.filter(item => !item.ok).length,
      guides,
    };
  }

  if (command === 'sheet') {
    const dataPath = argv._[1];
    if (!dataPath) throw new Error('需要数据文件：sheet <data.json> [--guide id]');
    const data = JSON.parse(fs.readFileSync(path.resolve(String(dataPath)), 'utf8'));
    const check = validateGuideData(data);
    if (!check.ok) {
      const summary = check.errors.slice(0, 5).map(item => `${item.path}: ${item.message}`).join('; ');
      throw new Error(`数据校验失败（${check.errors.length} 项）：${summary}`);
    }
    const document = {
      canvas: { width: 1200, height: 1600 },
      background: { color: '#f7f3ff', assetId: null, fit: 'cover', overlay: 0, overlayColor: '#000000' },
      layers: [],
      sheet: { template: 'build-v2', data },
    };
    let guide;
    if (argv.guide) {
      const id = await resolveGuide(String(argv.guide));
      const current = await api(`/api/admin/guides/${id}`);
      guide = (await api(`/api/admin/guides/${id}`, {
        method: 'PUT',
        body: { title: data.title, description: current.guide.description || '', slug: current.guide.slug, baseVersion: current.guide.version, document },
      })).guide;
    } else {
      const slug = String(argv.slug || `sheet-${crypto.randomUUID().slice(0, 8)}`);
      guide = (await api('/api/admin/guides', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: { title: data.title, description: '', slug, document },
      })).guide;
    }
    return { id: guide.id, version: guide.version, url: `${BASE}/sheet.html?id=${guide.id}` };
  }

  if (command === 'sheet-png') {
    const id = await resolveGuide(argv._[1]);
    const out = path.resolve(String(argv.out || path.join(HERE, '.tmp', `sheet-${id.slice(0, 8)}.png`)));
    const width = Number(argv.width || 1200);
    const height = Number(argv.height || 1600);
    return chromeScreenshot({ url: `${BASE}/sheet.html?id=${id}&export=1`, out, width, height });
  }

  if (command === 'open') {
    const id = await resolveGuide(argv._[1]);
    return { url: `${BASE}/editor.html?id=${id}` };
  }

  throw new Error(`未知命令：${command || '(空)'}\n可用命令：list/get/new/ops/undo/history/png/open`);
}

main().then(result => {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}).catch(error => {
  process.stderr.write(`${JSON.stringify({ error: error.message, status: error.status || null, details: error.payload || null }, null, 2)}\n`);
  process.exitCode = 1;
});
