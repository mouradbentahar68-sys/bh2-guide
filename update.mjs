import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, 'public', 'data');
const iconDir = path.join(root, 'public', 'icons', 'equips');
const RAW = 'https://raw.githubusercontent.com/RedBeanN/HSoD2Illustrate/master/';
const ICON = 'https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png/';

const args = new Set(process.argv.slice(2));
const dataOnly = args.has('--data-only');
const iconsOnly = args.has('--icons-only');

async function fetchBuffer(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      if (i < tries - 1) await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

async function pool(list, limit, fn) {
  let cursor = 0;
  let done = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= list.length) return;
      await fn(list[idx]);
      done++;
      if (done % 250 === 0) console.log(`  图标 ${done}/${list.length}`);
    }
  });
  await Promise.all(workers);
}

function iconName(img) {
  const s = String(img);
  return s.length < 4 ? s.padStart(3, '0') : s;
}

async function updateData() {
  console.log('拉取图鉴数据…');
  const versions = JSON.parse((await fetchBuffer(RAW + 'versions.json')).toString('utf8'));
  const merged = JSON.parse((await fetchBuffer(RAW + 'merged.json')).toString('utf8'));
  if (!Array.isArray(merged) || merged.length < 1000) throw new Error('数据不完整，已中止');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(path.join(dataDir, 'merged.json'), JSON.stringify(merged));
  await fs.writeFile(path.join(dataDir, 'versions.json'), JSON.stringify(versions, null, 2));
  console.log(`  数据 ${merged.length} 件，merged 版本 ${versions.merged?.version ?? '?'}`);
  return merged;
}

async function downloadIcons(items) {
  await fs.mkdir(iconDir, { recursive: true });
  const imgs = [...new Set(items.map(x => String(x.img ?? '')).filter(x => x && x !== '0' && x !== 'null'))];
  const existing = new Set(await fs.readdir(iconDir));
  const missing = imgs.filter(img => !existing.has(iconName(img) + '.png'));
  console.log(`图标 ${imgs.length} 个，缺 ${missing.length} 个`);
  let failed = 0;
  await pool(missing, 10, async img => {
    const file = path.join(iconDir, iconName(img) + '.png');
    try {
      const buf = await fetchBuffer(ICON + iconName(img) + '.png');
      if (buf.length > 100) await fs.writeFile(file, buf);
      else failed++;
    } catch {
      failed++;
    }
  });
  if (failed) console.log(`  失败 ${failed} 个，可再跑一次 npm run update 补齐`);
}

let items;
if (!iconsOnly) items = await updateData();
if (!dataOnly) {
  if (!items) {
    items = JSON.parse(await fs.readFile(path.join(dataDir, 'merged.json'), 'utf8'));
  }
  await downloadIcons(items);
}
console.log('完成');
