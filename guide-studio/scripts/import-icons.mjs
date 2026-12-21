#!/usr/bin/env node
/*
 * import-icons.mjs — 手工补图入口。
 *
 * 把 PNG/JPG/WebP 放进 guide-studio/data/incoming-icons/<key>.png，
 * 然后运行：
 *   node guide-studio/scripts/import-icons.mjs
 *
 * 会做：转 96px WebP → 写 web/assets/icons/<key>.webp → 更新 icon-index.json
 * （去掉 placeholder 标记）→ 把 missing-icons.json 对应项标成 found。
 *
 * 适用于那 16 个公开渠道拿不到的图标：以后从活动包、拆包、群里拿到原图时，
 * 丢进来重跑即可，不需要手工改索引。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULTS = {
  dir: path.resolve(HERE, '../data/incoming-icons'),
  iconsDir: path.resolve(HERE, '../web/assets/icons'),
  index: path.resolve(HERE, '../web/data/icon-index.json'),
  missing: path.resolve(HERE, '../data/missing-icons.json'),
  merged: path.resolve(HERE, '../../public/data/merged.json'),
};
const PYTHON = process.env.GUIDE_PYTHON || '/usr/local/bin/python3';
const EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const config = {
  dir: path.resolve(String(args.dir || DEFAULTS.dir)),
  iconsDir: path.resolve(String(args['icons-dir'] || DEFAULTS.iconsDir)),
  index: path.resolve(String(args.index || DEFAULTS.index)),
  missing: path.resolve(String(args.missing || DEFAULTS.missing)),
  merged: path.resolve(String(args.merged || DEFAULTS.merged)),
};
const dryRun = Boolean(args['dry-run']);
const force = Boolean(args.force);

function keyOf(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '0' || raw === 'null') return '';
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function atomicWrite(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, typeof value === 'string' ? value : JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function searchText(entry) {
  return [entry.title, entry.seriesText, entry.damageType, entry.baseType, entry.key]
    .filter(value => value !== undefined && value !== null && String(value) !== '')
    .join(' ');
}

const index = readJson(config.index, []);
if (!Array.isArray(index)) throw new Error('icon-index.json 不是数组');
const missing = readJson(config.missing, null);
const merged = readJson(config.merged, []);
if (!Array.isArray(merged)) throw new Error('merged.json 不是数组');

const mergedByKey = new Map();
for (const row of merged) {
  const key = keyOf(row?.img);
  if (!key) continue;
  const previous = mergedByKey.get(key);
  if (!previous || (Number(row.rarity) || 0) > (Number(previous.rarity) || 0)) mergedByKey.set(key, row);
}
const indexByKey = new Map(index.map((entry, position) => [String(entry.key), { entry, position }]));

fs.mkdirSync(config.dir, { recursive: true });
const files = fs.readdirSync(config.dir)
  .filter(name => EXTENSIONS.has(path.extname(name).toLowerCase()) && !name.startsWith('.'))
  .sort();

if (files.length === 0) {
  console.log(JSON.stringify({ imported: 0, skipped: 0, message: `incoming-icons 为空：${config.dir}` }, null, 2));
  process.exit(0);
}

const results = [];
for (const name of files) {
  const key = keyOf(path.basename(name, path.extname(name)));
  const source = path.join(config.dir, name);
  const existing = indexByKey.get(key);
  const missingEntry = (missing?.entries || []).find(item => String(item.key) === key);
  if (!key) {
    results.push({ file: name, status: 'skipped', reason: 'invalid_key' });
    continue;
  }
  if (!mergedByKey.has(key) && !existing && !missingEntry && !args.all) {
    results.push({ file: name, status: 'skipped', reason: 'unknown_key' });
    continue;
  }
  if (existing && !existing.entry.placeholder && !force) {
    results.push({ file: name, status: 'skipped', reason: 'already_exists' });
    continue;
  }

  const destination = path.join(config.iconsDir, `${key}.webp`);
  if (!dryRun) {
    fs.mkdirSync(config.iconsDir, { recursive: true });
    const temporary = path.join(config.iconsDir, `.${key}.webp.${process.pid}.tmp`);
    const converted = spawnSync(PYTHON, [path.resolve(HERE, 'icon-to-webp.py'), source, temporary], { encoding: 'utf8' });
    if (converted.status !== 0) {
      results.push({ file: name, status: 'failed', reason: 'convert_failed', detail: (converted.stderr || converted.stdout || '').slice(0, 300) });
      fs.rmSync(temporary, { force: true });
      continue;
    }
    fs.renameSync(temporary, destination);
  }

  const row = mergedByKey.get(key);
  const entry = {
    key,
    title: row?.title ?? missingEntry?.title ?? existing?.entry.title ?? key,
    type: row?.type ?? missingEntry?.type ?? existing?.entry.type ?? '',
    baseType: row?.baseType ?? existing?.entry.baseType ?? '',
    rarity: row?.rarity ?? missingEntry?.rarity ?? existing?.entry.rarity ?? null,
    img: row?.img ?? key,
    seriesText: row?.seriesText ?? existing?.entry.seriesText ?? '',
    damageType: row?.damageType ?? existing?.entry.damageType ?? '',
    url: `/assets/icons/${encodeURIComponent(key)}.webp`,
  };
  entry.search = searchText(entry);
  if (existing) index[existing.position] = entry;
  else { index.push(entry); indexByKey.set(key, { entry, position: index.length - 1 }); }

  if (missingEntry) {
    missingEntry.status = 'found';
    missingEntry.importedAt = new Date().toISOString();
    missingEntry.importedFrom = name;
  }
  results.push({ file: name, status: dryRun ? 'would_import' : 'imported', key, title: entry.title });
}

const collator = new Intl.Collator('zh-CN');
index.sort((a, b) => collator.compare(String(a.title ?? ''), String(b.title ?? '')) || String(a.key).localeCompare(String(b.key)));

if (!dryRun) {
  if (fs.existsSync(config.index)) fs.copyFileSync(config.index, `${config.index}.bak`);
  atomicWrite(config.index, JSON.stringify(index));
  if (missing && fs.existsSync(config.missing)) {
    fs.copyFileSync(config.missing, `${config.missing}.bak`);
    missing.generatedAt = new Date().toISOString();
    const summary = missing.summary || (missing.summary = {});
    summary.found = (missing.entries || []).filter(item => item.status === 'found').length;
    summary.placeholder = (missing.entries || []).filter(item => item.status === 'placeholder').length;
    atomicWrite(config.missing, JSON.stringify(missing, null, 2));
  }
}

console.log(JSON.stringify({
  dryRun,
  dir: config.dir,
  iconsDir: config.iconsDir,
  indexCount: index.length,
  results,
  imported: results.filter(item => item.status === 'imported' || item.status === 'would_import').length,
  skipped: results.filter(item => item.status === 'skipped').length,
  failed: results.filter(item => item.status === 'failed').length,
}, null, 2));
