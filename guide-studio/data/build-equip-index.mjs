#!/usr/bin/env node
/**
 * Build guide-studio/data/equip-index.json from public/data/merged.json.
 *
 * No npm dependencies. Run from anywhere:
 *   node guide-studio/data/build-equip-index.mjs
 *
 * The icon key rule mirrors guide-studio/scripts/build-icon-library.py:
 *   - "0" / empty img means "no icon";
 *   - short numeric img values are left-padded to three characters;
 *   - only keys with an existing WebP under guide-studio/web/assets/icons
 *     are kept, because the index exists to resolve an icon.
 *
 * If several merged rows share one icon key, the first row wins; a later row
 * replaces it only when it has a strictly higher rarity. This is the same
 * representative rule used by build-icon-library.py, so the semantic index
 * and the runtime icon index stay aligned.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(DATA_DIR, '..', '..');
const MERGED_FILE = path.join(PROJECT_ROOT, 'public', 'data', 'merged.json');
const ICON_DIR = path.join(PROJECT_ROOT, 'guide-studio', 'web', 'assets', 'icons');
const ICON_INDEX_FILE = path.join(PROJECT_ROOT, 'guide-studio', 'web', 'data', 'icon-index.json');
const ALIAS_FILE = path.join(DATA_DIR, 'equip-aliases.json');
const OUTPUT_FILE = path.join(DATA_DIR, 'equip-index.json');

/** type -> part for non-weapon equipment. */
const TYPE_TO_PART = new Map([
  ['costume', '服装'],
  ['pet', '使魔'],
  ['passiveSkill', '被动技能'],
]);

/**
 * Weapon part is the prefix before "-" in baseType. Keep this list explicit:
 * a new baseType must be reviewed by a human instead of silently becoming a
 * made-up part.
 */
const WEAPON_PART_PREFIXES = [
  '手枪',
  '自动步枪',
  '狙击枪',
  '霰弹',
  '近战',
  '投掷',
  '放置',
  '喷雾',
  '单兵火箭',
  '特殊',
];

function iconKey(value) {
  const raw = value == null ? '' : String(value);
  if (!raw || raw === '0') return '';
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

/** Conservative part derivation. Anything not explicitly understood is "unknown". */
function derivePart(row) {
  if (row.type === 'weapon') {
    const baseType = typeof row.baseType === 'string' ? row.baseType.trim() : '';
    if (!baseType) return 'unknown';
    for (const prefix of WEAPON_PART_PREFIXES) {
      if (baseType === prefix || baseType.startsWith(`${prefix}-`)) return prefix;
    }
    return 'unknown';
  }
  return TYPE_TO_PART.get(row.type) ?? 'unknown';
}

function rarityOf(row) {
  const value = Number(row?.rarity);
  return Number.isFinite(value) ? value : -1;
}

function compareKey(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeTitle(value) {
  return String(value ?? '')
    .trim()
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .toLowerCase();
}

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function sortedCounts(map) {
  return Object.fromEntries(
    [...map.entries()].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])),
  );
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function main() {
  if (!existsSync(MERGED_FILE)) {
    throw new Error(`Missing source file: ${MERGED_FILE}`);
  }
  if (!existsSync(ICON_DIR)) {
    throw new Error(`Missing icon directory: ${ICON_DIR}`);
  }

  const rows = readJson(MERGED_FILE);
  if (!Array.isArray(rows)) {
    throw new Error('public/data/merged.json must contain a top-level array');
  }

  const webpKeys = new Set(
    readdirSync(ICON_DIR)
      .filter((name) => name.endsWith('.webp'))
      .map((name) => name.slice(0, -'.webp'.length)),
  );

  const selected = new Map();
  const sourceTypeCounts = new Map();
  const sourceBaseTypeCounts = new Map();
  let invalidRows = 0;
  let noIconRows = 0;
  let missingIconRows = 0;
  let duplicateRows = 0;

  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      invalidRows += 1;
      continue;
    }

    increment(sourceTypeCounts, row.type == null ? 'null' : String(row.type));
    increment(
      sourceBaseTypeCounts,
      row.baseType == null || row.baseType === '' ? 'null' : String(row.baseType),
    );

    const title = typeof row.title === 'string' ? row.title.trim() : '';
    if (!title) {
      invalidRows += 1;
      continue;
    }

    const key = iconKey(row.img);
    if (!key) {
      noIconRows += 1;
      continue;
    }
    if (!webpKeys.has(key)) {
      missingIconRows += 1;
      continue;
    }

    const previous = selected.get(key);
    if (!previous) {
      selected.set(key, row);
      continue;
    }

    duplicateRows += 1;
    if (rarityOf(row) > rarityOf(previous)) {
      selected.set(key, row);
    }
  }

  const equips = {};
  for (const key of [...selected.keys()].sort(compareKey)) {
    const row = selected.get(key);
    equips[key] = {
      title: row.title.trim(),
      type: row.type ?? null,
      baseType: row.baseType ?? null,
      rarity: Number.isFinite(Number(row.rarity)) ? Number(row.rarity) : null,
      seriesText: row.seriesText ?? null,
      damageType: row.damageType ?? null,
      part: derivePart(row),
    };
  }

  const byTitle = {};
  for (const [key, equip] of Object.entries(equips)) {
    if (!byTitle[equip.title]) byTitle[equip.title] = [];
    byTitle[equip.title].push(key);
  }
  for (const keys of Object.values(byTitle)) {
    keys.sort(
      (a, b) =>
        (equips[b].rarity ?? -1) - (equips[a].rarity ?? -1) || compareKey(a, b),
    );
  }

  const orderedByTitle = {};
  for (const title of Object.keys(byTitle).sort(compareText)) {
    orderedByTitle[title] = byTitle[title];
  }

  const index = {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: Object.keys(equips).length,
    equips,
    byTitle: orderedByTitle,
  };

  mkdirSync(DATA_DIR, { recursive: true });
  const temporary = `${OUTPUT_FILE}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(index)}\n`, 'utf8');
  renameSync(temporary, OUTPUT_FILE);

  const indexTypeCounts = new Map();
  const indexBaseTypeCounts = new Map();
  const rarityCounts = new Map();
  const partCounts = new Map();
  for (const equip of Object.values(equips)) {
    increment(indexTypeCounts, equip.type ?? 'null');
    increment(indexBaseTypeCounts, equip.baseType ?? 'null');
    increment(rarityCounts, equip.rarity == null ? 'null' : String(equip.rarity));
    increment(partCounts, equip.part);
  }

  const duplicateTitles = Object.entries(byTitle)
    .filter(([, keys]) => keys.length > 1)
    .sort((a, b) => b[1].length - a[1].length || compareText(a[0], b[0]));
  const ambiguousAtTopRarity = [];
  for (const [title, keys] of Object.entries(byTitle)) {
    if (keys.length < 2) continue;
    const maxRarity = Math.max(...keys.map((key) => equips[key].rarity ?? -1));
    const topKeys = keys.filter((key) => (equips[key].rarity ?? -1) === maxRarity);
    if (topKeys.length > 1) {
      ambiguousAtTopRarity.push({ title, rarity: maxRarity, keys: topKeys });
    }
  }

  let iconIndexReport = null;
  if (existsSync(ICON_INDEX_FILE)) {
    const iconIndex = readJson(ICON_INDEX_FILE);
    const iconKeys = new Set(iconIndex.map((entry) => entry.key));
    const exactTitleMismatches = iconIndex.filter(
      (entry) => equips[entry.key] && equips[entry.key].title !== entry.title,
    );
    const normalizedTitleMismatches = exactTitleMismatches.filter(
      (entry) => normalizeTitle(equips[entry.key].title) !== normalizeTitle(entry.title),
    );
    iconIndexReport = {
      keys: iconKeys.size,
      missingFromEquipIndex: [...iconKeys].filter((key) => !equips[key]).length,
      extraInEquipIndex: Object.keys(equips).filter((key) => !iconKeys.has(key)).length,
      titleMismatches: {
        exact: exactTitleMismatches.length,
        afterTrimAndParenthesisNormalization: normalizedTitleMismatches.length,
        examples: exactTitleMismatches.slice(0, 5).map((entry) => ({
          key: entry.key,
          iconIndexTitle: entry.title,
          equipIndexTitle: equips[entry.key].title,
        })),
      },
    };
  }

  let aliasReport = null;
  if (existsSync(ALIAS_FILE)) {
    const aliasDocument = readJson(ALIAS_FILE);
    const aliases = aliasDocument?.aliases ?? {};
    const missingTargets = [];
    for (const [alias, targets] of Object.entries(aliases)) {
      for (const target of Array.isArray(targets) ? targets : [targets]) {
        if (typeof target !== 'string' || !byTitle[target.trim()]) {
          missingTargets.push({ alias, target });
        }
      }
    }
    aliasReport = {
      aliases: Object.keys(aliases).length,
      missingTargets,
    };
  }

  const summary = {
    output: path.relative(PROJECT_ROOT, OUTPUT_FILE),
    bytes: Buffer.byteLength(readFileSync(OUTPUT_FILE)),
    sourceRows: rows.length,
    indexEntries: index.count,
    skipped: {
      invalidRows,
      noIconRows,
      missingIconRows,
      duplicateRows,
    },
    sourceTypeCounts: sortedCounts(sourceTypeCounts),
    indexTypeCounts: sortedCounts(indexTypeCounts),
    sourceBaseTypeCounts: sortedCounts(sourceBaseTypeCounts),
    indexBaseTypeCounts: sortedCounts(indexBaseTypeCounts),
    rarityCounts: sortedCounts(rarityCounts),
    partCounts: sortedCounts(partCounts),
    duplicateTitles: {
      uniqueTitles: Object.keys(byTitle).length,
      duplicateTitleGroups: duplicateTitles.length,
      entriesInDuplicateGroups: duplicateTitles.reduce((sum, [, keys]) => sum + keys.length, 0),
      largestGroup: duplicateTitles[0]
        ? { title: duplicateTitles[0][0], count: duplicateTitles[0][1].length }
        : null,
      ambiguousAtTopRarity,
    },
    iconIndex: iconIndexReport,
    aliases: aliasReport,
  };

  console.log(JSON.stringify(summary, null, 2));
}

main();
