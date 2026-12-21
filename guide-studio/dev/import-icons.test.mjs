import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SCRIPT = path.join(ROOT, 'scripts/import-icons.mjs');
const EQUIP_PNG = path.resolve(ROOT, '../public/icons/equips/001.png');
const SOURCE_PNG = fs.existsSync(EQUIP_PNG) ? EQUIP_PNG : path.resolve(ROOT, 'templates/assets/frost-bg-portrait.png');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-icons-'));
  const incoming = path.join(dir, 'incoming');
  const icons = path.join(dir, 'icons');
  fs.mkdirSync(incoming, { recursive: true });
  fs.mkdirSync(icons, { recursive: true });
  fs.copyFileSync(SOURCE_PNG, path.join(incoming, '1486.png'));
  fs.writeFileSync(path.join(dir, 'merged.json'), JSON.stringify([
    { img: '1486', title: 'bilibili·22娘', type: 'weapon', baseType: '放置-人形', rarity: 4, seriesText: 'bilibili', damageType: 'physic' },
  ]));
  fs.writeFileSync(path.join(dir, 'icon-index.json'), JSON.stringify([
    { key: '1486', title: 'bilibili·22娘', type: 'weapon', baseType: '放置-人形', rarity: 4, img: '1486', seriesText: 'bilibili', damageType: 'physic', url: '/assets/icons/1486.webp', search: 'bilibili·22娘 bilibili physic 放置-人形 1486', placeholder: true },
  ]));
  fs.writeFileSync(path.join(dir, 'missing-icons.json'), JSON.stringify({
    entries: [{ key: '1486', title: 'bilibili·22娘', status: 'placeholder' }],
    summary: { total: 1, found: 0, placeholder: 1 },
  }));
  return { dir, incoming, icons };
}

function run(paths, extra = []) {
  return JSON.parse(execFileSync(process.execPath, [
    SCRIPT,
    '--dir', paths.incoming,
    '--icons-dir', paths.icons,
    '--index', path.join(paths.dir, 'icon-index.json'),
    '--missing', path.join(paths.dir, 'missing-icons.json'),
    '--merged', path.join(paths.dir, 'merged.json'),
    ...extra,
  ], { encoding: 'utf8' }));
}

test('import-icons：转换、去掉 placeholder、更新缺失表、二次跳过', () => {
  const paths = setup();
  try {
    const first = run(paths);
    assert.equal(first.imported, 1);
    const webp = path.join(paths.icons, '1486.webp');
    assert.ok(fs.existsSync(webp));
    const bytes = fs.readFileSync(webp);
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP');

    const index = JSON.parse(fs.readFileSync(path.join(paths.dir, 'icon-index.json'), 'utf8'));
    const entry = index.find(item => item.key === '1486');
    assert.equal(entry.placeholder, undefined);
    assert.equal(entry.url, '/assets/icons/1486.webp');
    assert.ok(entry.search.includes('放置-人形'));

    const missing = JSON.parse(fs.readFileSync(path.join(paths.dir, 'missing-icons.json'), 'utf8'));
    assert.equal(missing.entries[0].status, 'found');

    const second = run(paths);
    assert.equal(second.imported, 0);
    assert.equal(second.skipped, 1);
  } finally {
    fs.rmSync(paths.dir, { recursive: true, force: true });
  }
});

test('import-icons：未知 key 默认跳过，--all 允许导入', () => {
  const paths = setup();
  try {
    fs.renameSync(path.join(paths.incoming, '1486.png'), path.join(paths.incoming, '99001.png'));
    const skipped = run(paths);
    assert.equal(skipped.imported, 0);
    assert.equal(skipped.results[0].reason, 'unknown_key');
    const forced = run(paths, ['--all']);
    assert.equal(forced.imported, 1);
    assert.ok(fs.existsSync(path.join(paths.icons, '99001.webp')));
  } finally {
    fs.rmSync(paths.dir, { recursive: true, force: true });
  }
});

test('import-icons：dry-run 不写文件', () => {
  const paths = setup();
  try {
    const result = run(paths, ['--dry-run']);
    assert.equal(result.dryRun, true);
    assert.equal(result.imported, 1);
    assert.equal(fs.existsSync(path.join(paths.icons, '1486.webp')), false);
    const index = JSON.parse(fs.readFileSync(path.join(paths.dir, 'icon-index.json'), 'utf8'));
    assert.equal(index[0].placeholder, true);
  } finally {
    fs.rmSync(paths.dir, { recursive: true, force: true });
  }
});
