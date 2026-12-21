/**
 * Equipment name -> icon key lookup for the guide layout tool.
 *
 * Node-only: this module imports node:fs. Do not import it from browser code.
 * The browser should load equip-index.json directly and implement its own
 * lookup, or call a Node-side helper.
 *
 * Public API:
 *   loadEquipIndex({ file } = {})
 *   loadEquipAliases({ file } = {})       // optional helper
 *   resolveEquip(name, { rarity, key, index } = {})
 *   searchEquips(query, { limit = 20, index } = {})
 *
 * Design rule: never guess. A tie at the highest rarity returns
 * { ok: false, reason: 'ambiguous', candidates } with equip = null.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_INDEX_FILE = fileURLToPath(new URL('./equip-index.json', import.meta.url));
const DEFAULT_ALIAS_FILE = fileURLToPath(new URL('./equip-aliases.json', import.meta.url));

let defaultIndexCache = null;
let defaultAliasCache = null;
const titleMapCache = new WeakMap();
const aliasMapCache = new WeakMap();

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function resolveFile(file, fallback) {
  if (file === undefined || file === null) return fallback;
  if (file instanceof URL) return fileURLToPath(file);
  return path.resolve(String(file));
}

function validateIndex(index, source) {
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    throw new TypeError(`Invalid equip index (expected object): ${source}`);
  }
  if (!index.equips || typeof index.equips !== 'object' || Array.isArray(index.equips)) {
    throw new TypeError(`Invalid equip index (missing equips object): ${source}`);
  }
  if (!index.byTitle || typeof index.byTitle !== 'object' || Array.isArray(index.byTitle)) {
    throw new TypeError(`Invalid equip index (missing byTitle object): ${source}`);
  }
  return index;
}

/**
 * Synchronously load equip-index.json.
 * Relative `file` paths resolve against process.cwd(); the default path is
 * resolved relative to this module, so the function works from any cwd.
 * The default index is cached; an explicit file is always re-read.
 */
export function loadEquipIndex({ file } = {}) {
  if (file === undefined || file === null) {
    if (!defaultIndexCache) {
      defaultIndexCache = validateIndex(readJson(DEFAULT_INDEX_FILE), DEFAULT_INDEX_FILE);
    }
    return defaultIndexCache;
  }
  const target = resolveFile(file, DEFAULT_INDEX_FILE);
  return validateIndex(readJson(target), target);
}

/**
 * Load the alias document. A missing default alias file is tolerated and
 * treated as an empty alias table; the title index still works.
 */
export function loadEquipAliases({ file } = {}) {
  const isDefault = file === undefined || file === null;
  if (isDefault && defaultAliasCache) return defaultAliasCache;

  const target = resolveFile(file, DEFAULT_ALIAS_FILE);
  let document;
  try {
    document = readJson(target);
  } catch (error) {
    if (isDefault && error && error.code === 'ENOENT') {
      document = { aliases: {} };
    } else {
      throw error;
    }
  }

  const aliases =
    document && typeof document === 'object' && !Array.isArray(document)
      && document.aliases && typeof document.aliases === 'object' && !Array.isArray(document.aliases)
      ? document.aliases
      : {};

  const result = { ...document, aliases };
  if (isDefault) defaultAliasCache = result;
  return result;
}

/**
 * Trim, make case-insensitive, and unify full-width/half-width parentheses.
 * NFKC is deliberately not used: it would turn titles such as "⑨" into "9"
 * and create false collisions.
 */
export function normalizeEquipName(value) {
  return String(value ?? '')
    .trim()
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .toLowerCase();
}

function compareKey(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function rarityOf(equip) {
  const value = Number(equip?.rarity);
  return Number.isFinite(value) ? value : -1;
}

function normalizeRarity(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildTitleMap(index) {
  let map = titleMapCache.get(index);
  if (map) return map;

  map = new Map();
  for (const [title, keys] of Object.entries(index.byTitle)) {
    if (!Array.isArray(keys)) continue;
    const normalized = normalizeEquipName(title);
    if (!normalized) continue;

    let bucket = map.get(normalized);
    if (!bucket) {
      bucket = [];
      map.set(normalized, bucket);
    }
    for (const key of keys) {
      if (typeof key === 'string' && !bucket.includes(key)) bucket.push(key);
    }
  }
  titleMapCache.set(index, map);
  return map;
}

function buildAliasMap(aliasDocument) {
  const declared = aliasDocument?.aliases;
  const aliases =
    declared && typeof declared === 'object' && !Array.isArray(declared)
      ? declared
      : {};
  let map = aliasMapCache.get(aliases);
  if (map) return map;

  map = new Map();
  for (const [alias, targets] of Object.entries(aliases)) {
    const normalized = normalizeEquipName(alias);
    if (!normalized) continue;

    const titles = (Array.isArray(targets) ? targets : [targets])
      .filter((target) => typeof target === 'string' && target.trim());
    if (!titles.length) continue;

    let bucket = map.get(normalized);
    if (!bucket) {
      bucket = [];
      map.set(normalized, bucket);
    }
    for (const title of titles) {
      if (!bucket.includes(title)) bucket.push(title);
    }
  }
  aliasMapCache.set(aliases, map);
  return map;
}

function keysForTitle(index, titleMap, title) {
  const normalized = normalizeEquipName(title);
  if (!normalized) return [];
  const keys = titleMap.get(normalized) ?? [];
  return [...new Set(keys)].filter((key) => Boolean(index.equips[key]));
}

function withKey(key, equip) {
  return { key, ...equip };
}

function toCandidate(key, equip) {
  return {
    key,
    title: equip.title,
    rarity: equip.rarity,
    type: equip.type,
  };
}

/**
 * Pick the highest rarity. A remaining tie is ambiguous (no guessing).
 * `rarity`, when supplied, is a strict filter, not a preference.
 */
function resolveKeys(keys, index, rarity, reason) {
  let entries = [...new Set(keys)]
    .filter((key) => Boolean(index.equips[key]))
    .map((key) => ({ key, equip: index.equips[key] }));

  if (rarity !== null) {
    entries = entries.filter(({ equip }) => rarityOf(equip) === rarity);
  }
  if (!entries.length) {
    return { ok: false, equip: null, candidates: [], reason: 'not_found' };
  }

  const maxRarity = Math.max(...entries.map(({ equip }) => rarityOf(equip)));
  const top = entries.filter(({ equip }) => rarityOf(equip) === maxRarity);

  if (top.length === 1) {
    const [{ key, equip }] = top;
    return { ok: true, equip: withKey(key, equip), candidates: [], reason };
  }

  const candidates = top
    .sort((a, b) => compareKey(a.key, b.key))
    .slice(0, 5)
    .map(({ key, equip }) => toCandidate(key, equip));

  return { ok: false, equip: null, candidates, reason: 'ambiguous' };
}

/**
 * Resolve a name to exactly one equipment entry.
 *
 * Resolution order:
 *   1. `key` option, exact key match (strongest identity);
 *   2. exact title match, after trim / parentheses / case normalization;
 *   3. alias match (alias -> title list).
 *
 * For title/alias hits, the highest rarity wins. If several entries remain at
 * the same highest rarity, the result is ambiguous and candidates are returned
 * instead of picking one. `rarity` filters candidates before that comparison.
 */
export function resolveEquip(name, { rarity, key, index, aliases } = {}) {
  const idx = index ?? loadEquipIndex();
  const requestedRarity = normalizeRarity(rarity);

  if (key !== undefined && key !== null && String(key) !== '') {
    const keyText = String(key);
    if (idx.equips[keyText]) {
      return {
        ok: true,
        equip: withKey(keyText, idx.equips[keyText]),
        candidates: [],
        reason: 'key',
      };
    }
  }

  const titleMap = buildTitleMap(idx);
  const directKeys = keysForTitle(idx, titleMap, name);
  if (directKeys.length) {
    return resolveKeys(directKeys, idx, requestedRarity, 'title');
  }

  const aliasDocument = aliases === undefined ? loadEquipAliases() : aliases;
  const aliasMap = buildAliasMap(aliasDocument);
  const aliasTitles = aliasMap.get(normalizeEquipName(name)) ?? [];

  if (aliasTitles.length) {
    const aliasKeys = [];
    for (const title of aliasTitles) {
      aliasKeys.push(...keysForTitle(idx, titleMap, title));
    }
    if (aliasKeys.length) {
      return resolveKeys(aliasKeys, idx, requestedRarity, 'alias');
    }
  }

  return { ok: false, equip: null, candidates: [], reason: 'not_found' };
}

/**
 * Case/parenthesis-insensitive substring search over titles.
 * Prefix matches rank first, then shorter titles, then higher rarity, then key.
 * Returns full equipment records (including key) so callers can render them.
 */
export function searchEquips(query, { limit = 20, index } = {}) {
  const idx = index ?? loadEquipIndex();
  const normalizedQuery = normalizeEquipName(query);
  if (!normalizedQuery) return [];

  const parsedLimit = Number(limit);
  const max = Number.isFinite(parsedLimit) ? Math.max(0, Math.floor(parsedLimit)) : 20;
  if (max === 0) return [];

  const matches = [];
  for (const [key, equip] of Object.entries(idx.equips)) {
    const title = normalizeEquipName(equip.title);
    const position = title.indexOf(normalizedQuery);
    if (position < 0) continue;
    matches.push({
      key,
      equip,
      position,
      startsWith: position === 0,
      titleLength: title.length,
    });
  }

  matches.sort(
    (a, b) =>
      Number(b.startsWith) - Number(a.startsWith)
      || a.titleLength - b.titleLength
      || rarityOf(b.equip) - rarityOf(a.equip)
      || compareKey(a.key, b.key),
  );

  return matches.slice(0, max).map(({ key, equip }) => withKey(key, equip));
}
