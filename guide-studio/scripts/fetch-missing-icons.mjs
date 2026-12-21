#!/usr/bin/env node
/**
 * 补齐 project 中缺失的装备图标（崩坏学园2）。
 *
 * 数据流：
 *   public/data/merged.json         装备元数据（img 即图标 key）
 *   public/icons/equips/<key>.png   源 PNG（只有真正找到的才写这里）
 *   guide-studio/web/assets/icons/  96px 长边 WebP
 *   guide-studio/web/data/icon-index.json
 *   guide-studio/data/missing-icons.json
 *
 * 设计原则：
 *   1. 只接受 HTTP 200 且 magic bytes 确实是 PNG/WebP 的响应；
 *   2. 只接受近似方形的图（目录里的装备图标是 96/128 方形），
 *      避免把官网横幅、错误占位图当成图标；
 *   3. 找不到就生成透明底“缺图”占位 WebP，并在 missing-icons.json 记录，
 *      绝不拿同名但不同 key 的图冒充；
 *   4. 支持 --dry-run，只探测和打印计划，不写任何文件。
 *
 * 依赖：Node 18+（内置 fetch）、Pillow（与 build-icon-library.py 相同）。
 * 用法：
 *   node guide-studio/scripts/fetch-missing-icons.mjs --dry-run
 *   node guide-studio/scripts/fetch-missing-icons.mjs
 *   node guide-studio/scripts/fetch-missing-icons.mjs --keys 1486,1487
 *   node guide-studio/scripts/fetch-missing-icons.mjs --no-placeholder
 *   node guide-studio/scripts/fetch-missing-icons.mjs --allow-alias   # 默认关闭
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const MERGED_PATH = path.join(ROOT, 'public', 'data', 'merged.json');
const SOURCE_DIR = path.join(ROOT, 'public', 'icons', 'equips');
const WEB_ICON_DIR = path.join(ROOT, 'guide-studio', 'web', 'assets', 'icons');
const INDEX_PATH = path.join(ROOT, 'guide-studio', 'web', 'data', 'icon-index.json');
const MISSING_PATH = path.join(ROOT, 'guide-studio', 'data', 'missing-icons.json');
const INDEX_BACKUP = '/tmp/icon-index.backup.json';

const MAX_EDGE = 96;
const WEBP_QUALITY = 78;
const WEBP_METHOD = 6;
const INDEX_FIELDS = [
  'key',
  'title',
  'type',
  'baseType',
  'rarity',
  'img',
  'seriesText',
  'damageType',
  'url',
  'search',
];

const OFFICIAL_ICON = [
  'https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png',
  'https://static-image.benghuai.com/hsod2_webview/images/broadcast_top/equip_icon/png',
];
const OFFICIAL_WEBSITE = 'https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_website';
const HSOD2_RAW = 'https://raw.githubusercontent.com/RedBeanN/HSoD2/master/up-list/public/images/equip-icons';
const HSOD2_FORK_RAW = 'https://raw.githubusercontent.com/organization202510/HSoD2/master/up-list/public/images/equip-icons';
const HSOD2_ILLUSTRATE = 'https://github.com/RedBeanN/HSoD2Illustrate';
const OFFICIAL_DATA_API = 'https://www.benghuai.com/data/getData';

const PYTHON = fs.existsSync('/usr/local/bin/python3') ? '/usr/local/bin/python3' : 'python3';

const PY_CONVERT = `
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
with Image.open(src) as opened:
    image = opened.convert("RGBA")
if image.width <= 0 or image.height <= 0:
    raise SystemExit("invalid image dimensions")
if max(image.size) > ${MAX_EDGE}:
    image.thumbnail((${MAX_EDGE}, ${MAX_EDGE}), Image.Resampling.LANCZOS)
image.save(dst, format="WEBP", quality=${WEBP_QUALITY}, method=${WEBP_METHOD})
`;

const PY_PLACEHOLDER = `
import os
import sys
from PIL import Image, ImageDraw, ImageFont
dst = sys.argv[1]
image = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
font = None
for candidate in (
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
):
    if os.path.exists(candidate):
        try:
            font = ImageFont.truetype(candidate, 16)
            break
        except Exception:
            font = None
if font is None:
    font = ImageFont.load_default()
text = "缺图"
box = draw.textbbox((0, 0), text, font=font)
width, height = box[2] - box[0], box[3] - box[1]
draw.text((92 - width - box[0], 92 - height - box[1]), text, font=font, fill=(150, 150, 150, 180))
image.save(dst, format="WEBP", quality=${WEBP_QUALITY}, method=${WEBP_METHOD})
`;

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = {
    dryRun: false,
    keys: null,
    placeholders: true,
    allowAlias: false,
    force: false,
    concurrency: 4,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--no-placeholder') options.placeholders = false;
    else if (arg === '--allow-alias') options.allowAlias = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--keys') {
      options.keys = String(argv[++i] || '')
        .split(',')
        .map(value => value.trim())
        .filter(Boolean);
    } else if (arg.startsWith('--keys=')) {
      options.keys = arg.slice('--keys='.length).split(',').map(value => value.trim()).filter(Boolean);
    } else if (arg === '--concurrency') {
      options.concurrency = Math.max(1, Math.min(8, Number(argv[++i]) || 4));
    } else if (arg === '--help' || arg === '-h') {
      console.log(`用法: node guide-studio/scripts/fetch-missing-icons.mjs [选项]

选项:
  --dry-run          只探测来源并打印计划，不写入任何文件
  --keys a,b,c       只处理指定 key（默认处理所有缺 public PNG 的 key）
  --no-placeholder   找不到时不生成“缺图”占位图
  --allow-alias      允许用官网接口中同 title 的其它 key 图标兜底（默认关闭）
  --force            即使 public PNG 已存在也重新探测/下载
  --concurrency N    并发探测的 key 数量（默认 4，最大 8）
  -h, --help         显示帮助
`);
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return options;
}

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

const exists = file => fs.existsSync(file);

function iconKey(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  if (!raw || raw === '0') return '';
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

function safeKey(value) {
  const raw = String(value ?? '');
  return Boolean(raw) && raw !== '.' && raw !== '..' && path.basename(raw) === raw;
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function sniffFormat(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  return 'unknown';
}

function pngDimensions(buffer) {
  if (buffer.length < 24 || buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function webpDimensions(buffer) {
  if (buffer.length < 30) return null;
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    const width = 1 + (bits & 0x3fff);
    const height = 1 + ((bits >>> 14) & 0x3fff);
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    const start = 20;
    if (
      buffer.length >= start + 10 &&
      buffer[start + 3] === 0x9d &&
      buffer[start + 4] === 0x01 &&
      buffer[start + 5] === 0x2a
    ) {
      const width = buffer.readUIntLE(start + 6, 2) & 0x3fff;
      const height = buffer.readUIntLE(start + 8, 2) & 0x3fff;
      return { width, height };
    }
  }
  return null;
}

function inspectImage(buffer) {
  const format = sniffFormat(buffer);
  let size = null;
  if (format === 'png') size = pngDimensions(buffer);
  else if (format === 'webp') size = webpDimensions(buffer);
  return { format, width: size?.width || null, height: size?.height || null, bytes: buffer.length };
}

function iconSuitability(info) {
  if (info.format !== 'png' && info.format !== 'webp') {
    return { ok: false, reason: `不是 PNG/WebP（magic=${info.format}）` };
  }
  if (!info.width || !info.height) {
    return { ok: false, reason: '无法读取图片尺寸' };
  }
  const ratio = info.width / info.height;
  if (ratio < 0.8 || ratio > 1.25) {
    return { ok: false, reason: `非方形（${info.width}×${info.height}），疑似横幅或占位图` };
  }
  if (info.width < 64 || info.height < 64) {
    return { ok: false, reason: `尺寸过小（${info.width}×${info.height}）` };
  }
  return { ok: true, reason: `${info.format} ${info.width}×${info.height}` };
}

async function fetchBuffer(url, timeoutMs = 15000, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'bh2-guide-studio-icon-fetcher/1.0',
        accept: 'image/png,image/webp,image/*;q=0.8,*/*;q=0.5',
        ...(init.headers || {}),
      },
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    return {
      status: response.status,
      ok: response.ok,
      contentType: response.headers.get('content-type') || '',
      buffer,
      elapsedMs: Date.now() - started,
      url: response.url || url,
    };
  } finally {
    clearTimeout(timer);
  }
}

function runPython(code, args) {
  const result = spawnSync(PYTHON, ['-c', code, ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Pillow 处理失败: ${(result.stderr || result.stdout || '').trim()}`);
  }
}

async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  await fsp.writeFile(temporary, data);
  await fsp.rename(temporary, file);
}

async function convertToPng(sourceBuffer, format, destination) {
  const temporarySource = path.join('/tmp', `bh2-icon-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.${format}`);
  await fsp.writeFile(temporarySource, sourceBuffer);
  try {
    const result = spawnSync(PYTHON, [
      '-c',
      `import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
with Image.open(src) as opened:
    opened.convert("RGBA").save(dst, format="PNG")
`,
      temporarySource,
      destination,
    ], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error((result.stderr || '').trim() || 'PNG 转换失败');
  } finally {
    await fsp.unlink(temporarySource).catch(() => {});
  }
}

async function makeWebp(sourcePng, destination) {
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  try {
    runPython(PY_CONVERT, [sourcePng, temporary]);
    const info = inspectImage(await fsp.readFile(temporary));
    if (info.format !== 'webp') throw new Error('Pillow 未生成有效 WebP');
    await fsp.rename(temporary, destination);
    return info;
  } finally {
    await fsp.unlink(temporary).catch(() => {});
  }
}

async function makePlaceholder(destination) {
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  try {
    runPython(PY_PLACEHOLDER, [temporary]);
    const info = inspectImage(await fsp.readFile(temporary));
    if (info.format !== 'webp' || info.width !== 96 || info.height !== 96) {
      throw new Error('占位图生成失败');
    }
    await fsp.rename(temporary, destination);
    return info;
  } finally {
    await fsp.unlink(temporary).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 数据与索引
// ---------------------------------------------------------------------------

function loadMergedRows() {
  const rows = JSON.parse(fs.readFileSync(MERGED_PATH, 'utf8'));
  if (!Array.isArray(rows)) throw new Error('merged.json 不是数组');
  const byKey = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const key = iconKey(row.img);
    if (!key || !safeKey(key)) continue;
    const previous = byKey.get(key);
    if (!previous || Number(row.rarity) > Number(previous.rarity)) byKey.set(key, row);
  }
  return { rows, byKey };
}

function missingKeys(byKey, options) {
  if (options.keys) {
    return options.keys.map(key => iconKey(key)).filter(Boolean);
  }
  return [...byKey.keys()]
    .filter(key => !exists(path.join(SOURCE_DIR, `${key}.png`)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function buildIndexEntry(key, row) {
  const entry = {
    key,
    title: row.title ?? null,
    type: row.type ?? null,
    baseType: row.baseType ?? null,
    rarity: row.rarity ?? null,
    img: iconKey(row.img),
    seriesText: row.seriesText ?? null,
    damageType: row.damageType ?? null,
    url: `/assets/icons/${key}.webp`,
    search: [row.title, row.seriesText, row.damageType, row.baseType, key]
      .filter(value => value !== null && value !== undefined && String(value) !== '')
      .join(' '),
  };
  return Object.fromEntries(INDEX_FIELDS.map(field => [field, entry[field]]));
}

function insertEntry(index, entry) {
  const position = index.findIndex(item => String(item.key) === String(entry.key));
  if (position >= 0) {
    index[position] = entry;
    return 'updated';
  }
  // 同名条目（5★/6★、普通版/活动版）必须相邻，并按 key 升序插入。
  // 仅靠中文 collator 会对同名项产生不确定位置，也会受历史排序中的少量 inversion 影响。
  const sameTitle = [];
  for (let i = 0; i < index.length; i += 1) {
    if (String(index[i].title ?? '') === String(entry.title ?? '')) sameTitle.push(i);
  }
  if (sameTitle.length) {
    let target = sameTitle[sameTitle.length - 1] + 1;
    for (const i of sameTitle) {
      if (String(index[i].key) > String(entry.key)) {
        target = i;
        break;
      }
    }
    index.splice(target, 0, entry);
    return 'inserted';
  }
  // 中文排序时忽略标题里的装饰性标点（「」·【】等），否则 Node 的 ICU
  // 会把「嵐」排在“莱茵”前面，与 build-icon-library.py 的 Python locale 顺序不一致。
  const collationTitle = value => String(value ?? '').replace(
    /[\s\u3000·・「」『』【】\[\]()（）<>《》\-—–_/\\.,，。:：;；!！?？'"“”‘’+＋&＆]/g,
    '',
  );
  const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'variant' });
  const shouldComeBefore = (left, right) => {
    const comparison = collator.compare(collationTitle(left.title), collationTitle(right.title));
    if (comparison !== 0) return comparison < 0;
    return String(left.key) < String(right.key);
  };
  let low = 0;
  let high = index.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (shouldComeBefore(index[middle], entry)) low = middle + 1;
    else high = middle;
  }
  index.splice(low, 0, entry);
  return 'inserted';
}

function validateIndex(index, baselineCount) {
  if (!Array.isArray(index)) throw new Error('icon-index.json 不是数组');
  if (index.length < baselineCount) throw new Error(`条目数减少: ${baselineCount} -> ${index.length}`);
  const seen = new Set();
  for (const entry of index) {
    for (const field of INDEX_FIELDS) {
      if (!(field in entry)) throw new Error(`条目 ${entry?.key ?? '?'} 缺少字段 ${field}`);
    }
    const key = String(entry.key);
    if (seen.has(key)) throw new Error(`重复 key: ${key}`);
    seen.add(key);
  }
  return { entries: index.length, uniqueKeys: seen.size };
}

// ---------------------------------------------------------------------------
// 来源探测
// ---------------------------------------------------------------------------

function directSources(key) {
  return [
    ...OFFICIAL_ICON.map(base => ({
      name: base.includes('static-image') ? 'official-cdn-icon-benghuai' : 'official-cdn-icon-mihoyo',
      url: `${base}/${key}.png`,
    })),
    {
      name: 'official-cdn-webp-mihoyo',
      url: `https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/webp/${key}.webp`,
    },
    { name: 'official-website-art', url: `${OFFICIAL_WEBSITE}/${key}.png` },
    { name: 'github-hsod2', url: `${HSOD2_RAW}/${key}.png` },
    { name: 'github-hsod2-fork', url: `${HSOD2_FORK_RAW}/${key}.png` },
  ];
}

async function waybackSnapshot(url) {
  try {
    const response = await fetch(
      `https://archive.org/wayback/available?url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'bh2-guide-studio-icon-fetcher/1.0' } },
    );
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const json = await response.json();
    const closest = json?.archived_snapshots?.closest;
    if (!closest?.url) return { error: '无归档快照' };
    return { url: String(closest.url).replace(/^http:/, 'https:'), timestamp: closest.timestamp || '' };
  } catch (error) {
    return { error: error.message || String(error) };
  }
}

async function probeSource(source) {
  try {
    const result = await fetchBuffer(source.url);
    if (!result.ok) {
      return {
        attempt: { source: source.name, url: source.url, result: `http-${result.status}`, detail: result.contentType },
        hit: null,
      };
    }
    const info = inspectImage(result.buffer);
    const suitability = iconSuitability(info);
    if (!suitability.ok) {
      return {
        attempt: {
          source: source.name,
          url: result.url,
          result: 'invalid-image',
          detail: suitability.reason,
        },
        hit: null,
      };
    }
    return {
      attempt: {
        source: source.name,
        url: result.url,
        result: 'ok',
        detail: suitability.reason,
      },
      hit: { ...info, buffer: result.buffer, source: source.name, url: result.url },
    };
  } catch (error) {
    return {
      attempt: {
        source: source.name,
        url: source.url,
        result: 'network-error',
        detail: error.name === 'AbortError' ? '请求超时' : error.message || String(error),
      },
      hit: null,
    };
  }
}

async function loadOfficialEquipment() {
  try {
    const result = await fetchBuffer(OFFICIAL_DATA_API, 25000, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'type=equipment&page_num=1&page_size=5000',
    });
    if (!result.ok) return { rows: [], error: `HTTP ${result.status}` };
    const json = JSON.parse(result.buffer.toString('utf8'));
    if (json.retcode !== 1 || !Array.isArray(json.data)) {
      return { rows: [], error: json.msg || '接口返回异常' };
    }
    return { rows: json.data, error: null };
  } catch (error) {
    return { rows: [], error: error.message || String(error) };
  }
}

function aliasesFor(row, equipmentRows) {
  const title = String(row.title ?? '').trim();
  if (!title) return [];
  return equipmentRows
    .filter(item => String(item.name ?? '').trim() === title)
    .map(item => {
      const icon = String(item.icon || '').replace(/^http:/, 'https:');
      const key = path.basename(icon).replace(/\.[a-z0-9]+$/i, '');
      return { key, rarity: Number(item.rarity), icon };
    })
    .filter(item => item.icon && item.key);
}

function indexAliases(row, index, excludeKeys = new Set()) {
  const title = String(row.title ?? '').trim();
  if (!title || !Array.isArray(index)) return [];
  const target = iconKey(row.img);
  return index
    .filter(item => String(item.title ?? '').trim() === title
      && String(item.key) !== target
      && !excludeKeys.has(String(item.key)))
    .map(item => ({
      key: String(item.key),
      rarity: Number(item.rarity),
      icon: item.url || `/assets/icons/${item.key}.webp`,
      local: true,
    }))
    .filter(item => item.icon);
}

function uniqueAliases(list) {
  const map = new Map();
  for (const item of list) if (!map.has(item.key)) map.set(item.key, item);
  return [...map.values()];
}

async function probeAlias(row, equipmentRows) {
  const candidates = aliasesFor(row, equipmentRows)
    .sort((a, b) => Math.abs(a.rarity - Number(row.rarity)) - Math.abs(b.rarity - Number(row.rarity)) || b.rarity - a.rarity);
  if (!candidates.length) return { attempt: null, hit: null, candidates };
  for (const candidate of candidates) {
    const probe = await probeSource({
      name: `official-data-api-alias-${candidate.key}`,
      url: candidate.icon,
    });
    if (probe.hit) {
      return {
        attempt: { ...probe.attempt, result: 'alias-ok', detail: `${probe.attempt.detail}; 同标题 key=${candidate.key} ${candidate.rarity}★` },
        hit: { ...probe.hit, aliasKey: candidate.key },
        candidates,
      };
    }
  }
  return { attempt: null, hit: null, candidates };
}

async function findImage(key, row, context) {
  const attempts = [];
  for (const source of directSources(key)) {
    const probe = await probeSource(source);
    attempts.push(probe.attempt);
    if (probe.hit) return { hit: probe.hit, attempts, aliasCandidates: [] };
  }

  const wayback = await waybackSnapshot(`${OFFICIAL_ICON[0]}/${key}.png`);
  if (wayback.url) {
    const probe = await probeSource({ name: 'wayback-official-cdn', url: wayback.url });
    attempts.push(probe.attempt);
    if (probe.hit) return { hit: probe.hit, attempts, aliasCandidates: [] };
  } else {
    attempts.push({ source: 'wayback-official-cdn', url: `${OFFICIAL_ICON[0]}/${key}.png`, result: 'no-snapshot', detail: wayback.error || '无归档' });
  }

  attempts.push({
    source: 'github-hsod2illustrate',
    url: HSOD2_ILLUSTRATE,
    result: 'no-icons',
    detail: '该仓库只包含 merged/beta/original JSON 与类型定义，没有图标文件',
  });
  attempts.push({
    source: 'miyoushe-bh2-wiki',
    url: 'https://www.miyoushe.com/bh2/wiki/',
    result: 'no-public-api',
    detail: '页面为前端 SPA；探测 bbs-api.miyoushe.com/bh2/wapi/getWikiHome|getWikiList 均返回 404，没有按 id/img 取图的公开接口',
  });

  // 现有 icon-index 中同 title 的其它 key（例如 28026 雷鸣萨迦 -> 21040），
  // 只作为“别名候选”记录，绝不自动当成精确 key 的图标。
  const localAliases = indexAliases(row, context.index, context.targetKeys);
  if (localAliases.length) {
    attempts.push({
      source: 'icon-index-same-title',
      url: null,
      result: 'alias-only',
      detail: localAliases.map(item => `${item.key}(${item.rarity}★)`).join(', '),
    });
  }

  const equipment = context.equipment;
  let candidates = [];
  if (equipment.error) {
    attempts.push({ source: 'official-data-api', url: OFFICIAL_DATA_API, result: 'unavailable', detail: equipment.error });
  } else {
    candidates = aliasesFor(row, equipment.rows);
    attempts.push({
      source: 'official-data-api',
      url: OFFICIAL_DATA_API,
      result: candidates.length ? 'alias-only' : 'no-same-title',
      detail: candidates.length
        ? candidates.map(item => `${item.key}(${item.rarity}★)`).join(', ')
        : '官网装备接口中没有同名条目',
    });
  }
  const allAliases = uniqueAliases([...localAliases, ...candidates]);
  if (context.allowAlias && candidates.length) {
    const alias = await probeAlias(row, equipment.rows);
    if (alias.attempt) attempts.push(alias.attempt);
    if (alias.hit) return { hit: alias.hit, attempts, aliasCandidates: allAliases };
    return { hit: null, attempts, aliasCandidates: allAliases };
  }

  return { hit: null, attempts, aliasCandidates: allAliases };
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function pool(list, limit, worker) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (cursor < list.length) {
        const index = cursor;
        cursor += 1;
        await worker(list[index], index);
      }
    }),
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!exists(MERGED_PATH)) throw new Error(`找不到 ${MERGED_PATH}`);
  if (!exists(INDEX_PATH)) throw new Error(`找不到 ${INDEX_PATH}`);

  const { byKey } = loadMergedRows();
  const keys = missingKeys(byKey, options);
  const unknown = keys.filter(key => !byKey.has(key));
  if (unknown.length) throw new Error(`merged.json 中不存在这些 key: ${unknown.join(', ')}`);

  const baselineIndex = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  const baselineCount = baselineIndex.length;
  const equipment = await loadOfficialEquipment();

  console.log(`${options.dryRun ? '[dry-run] ' : ''}待处理 ${keys.length} 个 key；官网装备接口 ${equipment.error ? `不可用（${equipment.error}）` : `${equipment.rows.length} 条`}`);
  console.log(`icon-index.json 基线 ${baselineCount} 条\n`);

  // 所有没有源 PNG 的 key 都算“缺图”，即使本次只处理其中一部分，
  // 也不能把另一个缺图 key 当成别名候选。
  const allMissingKeys = new Set(
    [...byKey.keys()].filter(key => !exists(path.join(SOURCE_DIR, `${key}.png`))),
  );
  const context = { equipment, allowAlias: options.allowAlias, index: baselineIndex, targetKeys: allMissingKeys };
  const results = new Map();

  await pool(keys, options.concurrency, async key => {
    const row = byKey.get(key);
    const pngPath = path.join(SOURCE_DIR, `${key}.png`);
    const webpPath = path.join(WEB_ICON_DIR, `${key}.webp`);
    const label = `${key} ${row.title ?? ''}`;

    if (exists(pngPath) && !options.force) {
      const info = inspectImage(fs.readFileSync(pngPath));
      if (iconSuitability(info).ok) {
        const result = {
          key,
          row,
          status: 'found',
          source: { name: 'local-png', url: relative(pngPath) },
          attempts: [{ source: 'local-png', url: relative(pngPath), result: 'ok', detail: iconSuitability(info).reason }],
          aliasCandidates: [],
          png: pngPath,
          webp: webpPath,
        };
        results.set(key, result);
        if (!options.dryRun && (!exists(webpPath) || options.force)) await makeWebp(pngPath, webpPath);
        console.log(`[found] ${label} <- 本地 ${relative(pngPath)}`);
        return;
      }
    }

    const found = await findImage(key, row, context);
    if (found.hit) {
      const isAlias = Boolean(found.hit.aliasKey);
      const result = {
        key,
        row,
        status: 'found',
        source: {
          name: found.hit.source,
          url: found.hit.url,
          aliasKey: found.hit.aliasKey || null,
        },
        attempts: found.attempts,
        aliasCandidates: found.aliasCandidates,
        png: pngPath,
        webp: webpPath,
      };
      results.set(key, result);
      if (!options.dryRun) {
        await fsp.mkdir(SOURCE_DIR, { recursive: true });
        if (found.hit.format === 'png') {
          await fsp.writeFile(pngPath, found.hit.buffer);
        } else {
          await convertToPng(found.hit.buffer, found.hit.format, pngPath);
        }
        const webpInfo = await makeWebp(pngPath, webpPath);
        console.log(`[found] ${label} <- ${found.hit.source}${isAlias ? ` (alias ${found.hit.aliasKey})` : ''} ${webpInfo.width}×${webpInfo.height}`);
      } else {
        console.log(`[dry-run][found] ${label} <- ${found.hit.source} ${found.hit.width}×${found.hit.height}`);
      }
      return;
    }

    if (options.placeholders) {
      results.set(key, {
        key,
        row,
        status: 'placeholder',
        source: null,
        attempts: found.attempts,
        aliasCandidates: found.aliasCandidates,
        png: null,
        webp: webpPath,
      });
      if (!options.dryRun) {
        if (!exists(webpPath) || options.force) await makePlaceholder(webpPath);
        console.log(`[placeholder] ${label} -> ${relative(webpPath)}`);
      } else {
        console.log(`[dry-run][placeholder] ${label} -> ${relative(webpPath)}`);
      }
      return;
    }

    results.set(key, {
      key,
      row,
      status: 'missing',
      source: null,
      attempts: found.attempts,
      aliasCandidates: found.aliasCandidates,
      png: null,
      webp: null,
    });
    console.log(`[missing] ${label}`);
  });

  const summary = {
    total: keys.length,
    found: [...results.values()].filter(item => item.status === 'found').length,
    placeholder: [...results.values()].filter(item => item.status === 'placeholder').length,
    missing: [...results.values()].filter(item => item.status === 'missing').length,
    indexBefore: baselineCount,
    indexAfter: baselineCount,
  };

  if (!options.dryRun) {
    // 1) 备份运行时索引（只在备份不存在时写，避免覆盖最初的原件）。
    if (!exists(INDEX_BACKUP)) {
      await fsp.copyFile(INDEX_PATH, INDEX_BACKUP);
    }

    // 2) 合并 icon-index.json。真实找到的条目允许覆盖；占位条目只增不改。
    const nextIndex = baselineIndex.map(entry => ({ ...entry }));
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    for (const result of results.values()) {
      if (result.status !== 'found' && result.status !== 'placeholder') continue;
      const entry = buildIndexEntry(result.key, result.row);
      const existing = nextIndex.find(item => String(item.key) === String(result.key));
      if (existing && result.status === 'placeholder') {
        skipped += 1;
        continue;
      }
      const action = insertEntry(nextIndex, entry);
      if (action === 'inserted') inserted += 1;
      else updated += 1;
    }
    const validation = validateIndex(nextIndex, baselineCount);
    const temporary = `${INDEX_PATH}.tmp`;
    await fsp.writeFile(temporary, `${JSON.stringify(nextIndex, null, 2)}\n`);
    await fsp.rename(temporary, INDEX_PATH);
    const persisted = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
    const persistedValidation = validateIndex(persisted, baselineCount);
    summary.indexAfter = persistedValidation.entries;
    summary.indexInserted = inserted;
    summary.indexUpdated = updated;
    summary.indexPlaceholderSkipped = skipped;

    // 3) 写 missing-icons.json，保留历史条目。
    let previous = { entries: [] };
    if (exists(MISSING_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(MISSING_PATH, 'utf8'));
        if (parsed && Array.isArray(parsed.entries)) previous = parsed;
      } catch {
        previous = { entries: [] };
      }
    }
    const entryMap = new Map(previous.entries.map(entry => [String(entry.key), entry]));
    for (const result of results.values()) {
      const title = result.row.title ?? null;
      const base = {
        key: result.key,
        title,
        type: result.row.type ?? null,
        rarity: result.row.rarity ?? null,
        status: result.status,
        attempts: result.attempts,
        aliasCandidates: result.aliasCandidates || [],
        files: {
          png: result.status === 'found' ? relative(result.png) : null,
          webp: result.webp ? relative(result.webp) : null,
        },
        updatedAt: new Date().toISOString(),
      };
      if (result.status === 'found') {
        base.source = result.source;
        base.note = result.source?.aliasKey
          ? `精确 key 的公开图不存在；使用官网接口同标题条目 ${result.source.aliasKey} 的图标兜底（--allow-alias）。`
          : '已写入源 PNG 并生成 96px WebP。';
      } else if (result.status === 'placeholder') {
        base.note = '公开来源没有该 key 的方形图标；已生成 96px 透明底“缺图”占位 WebP，仅用于编辑台占位，不代表真实图标。';
      } else {
        base.note = '公开来源没有该 key 的方形图标，且未生成占位图。';
      }
      entryMap.set(result.key, base);
    }
    const entries = [...entryMap.values()].sort((a, b) => {
      const left = String(a.key);
      const right = String(b.key);
      return left.localeCompare(right, 'en', { numeric: true });
    });
    const allSummary = {
      total: entries.length,
      found: entries.filter(entry => entry.status === 'found').length,
      placeholder: entries.filter(entry => entry.status === 'placeholder').length,
      missing: entries.filter(entry => entry.status === 'missing').length,
    };
    const payload = {
      generatedAt: new Date().toISOString(),
      generator: 'guide-studio/scripts/fetch-missing-icons.mjs',
      sourceOfTruth: 'public/data/merged.json',
      summary: allSummary,
      entries,
    };
    await fsp.mkdir(path.dirname(MISSING_PATH), { recursive: true });
    await writeAtomic(MISSING_PATH, `${JSON.stringify(payload, null, 2)}\n`);
    console.log(`\nicon-index.json: ${baselineCount} -> ${persistedValidation.entries}（新增 ${inserted}，更新 ${updated}，占位跳过 ${skipped}）`);
    console.log(`missing-icons.json: ${allSummary.total} 条（found ${allSummary.found} / placeholder ${allSummary.placeholder} / missing ${allSummary.missing}）`);
  } else {
    console.log('\n[dry-run] 未写入任何文件。');
  }

  console.log('\n汇总:');
  console.log(JSON.stringify(summary, null, 2));
  for (const key of keys) {
    const result = results.get(key);
    if (!result) continue;
    const alias = result.aliasCandidates?.length
      ? `；同标题候选 ${result.aliasCandidates.map(item => `${item.key}(${item.rarity}★)`).join(', ')}`
      : '';
    console.log(`- ${key} ${result.row.title ?? ''}: ${result.status}${alias}`);
  }

  if (summary.found === 0 && summary.placeholder > 0) {
    console.log('\n注意: 本次没有找到任何精确 key 的真实图标；所有未找到项均以“缺图”占位，详见 missing-icons.json。');
  }
  return summary;
}

main().catch(error => {
  console.error(`失败: ${error.message || error}`);
  process.exitCode = 1;
});
