/*
 * icon-lookup.js — 装备名 → 图标 key 的本地查表与消歧。
 * 只读 icon-index.json / merged 派生的索引，不做任何猜测。
 */

const normalize = value => String(value ?? '')
  .normalize('NFKC')
  .replace(/[\s\u3000]+/g, '')
  .toLowerCase();

const rarityOf = entry => Number(entry?.rarity) || 0;

export function createIconLookup(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const byKey = new Map();
  const byTitle = new Map();
  for (const entry of list) {
    if (!entry || entry.key === undefined) continue;
    byKey.set(String(entry.key), entry);
    const title = normalize(entry.title);
    if (!title) continue;
    if (!byTitle.has(title)) byTitle.set(title, []);
    byTitle.get(title).push(entry);
  }
  for (const bucket of byTitle.values()) {
    bucket.sort((a, b) => Number(Boolean(a.placeholder)) - Number(Boolean(b.placeholder))
      || rarityOf(b) - rarityOf(a) || String(a.key).localeCompare(String(b.key)));
  }

  const view = entry => ({
    key: String(entry.key),
    title: entry.title ?? '',
    type: entry.type ?? '',
    baseType: entry.baseType ?? '',
    rarity: entry.rarity ?? null,
    seriesText: entry.seriesText ?? '',
    url: entry.url || `/assets/icons/${encodeURIComponent(entry.key)}.webp`,
    placeholder: Boolean(entry.placeholder),
  });

  function candidatesFor(query, limit = 8) {
    const needle = normalize(query);
    if (!needle) return [];
    return list
      .filter(entry => normalize(entry.title).includes(needle) || String(entry.key).includes(needle))
      .sort((a, b) => Number(Boolean(a.placeholder)) - Number(Boolean(b.placeholder)) || rarityOf(b) - rarityOf(a))
      .slice(0, limit)
      .map(view);
  }

  function resolve(query, { rarity = null, key = null } = {}) {
    if (key !== null && key !== undefined && key !== '') {
      const entry = byKey.get(String(key));
      if (entry) return { ok: true, icon: view(entry), candidates: [], reason: 'key' };
    }
    const raw = String(query ?? '').trim();
    if (!raw) return { ok: false, icon: null, candidates: [], reason: 'empty' };
    const direct = byKey.get(raw);
    if (direct) return { ok: true, icon: view(direct), candidates: [], reason: 'key' };

    let matches = byTitle.get(normalize(raw)) || [];
    if (!matches.length) {
      return { ok: false, icon: null, candidates: candidatesFor(raw), reason: 'not_found' };
    }
    const real = matches.filter(entry => !entry.placeholder);
    if (real.length) matches = real;
    if (rarity !== null && rarity !== undefined) {
      const wanted = Number(rarity);
      const filtered = matches.filter(entry => Number(entry.rarity) === wanted);
      if (filtered.length) matches = filtered;
    }
    if (matches.length === 1) return { ok: true, icon: view(matches[0]), candidates: matches.map(view), reason: 'title' };
    const top = rarityOf(matches[0]);
    const topMatches = matches.filter(entry => rarityOf(entry) === top);
    if (topMatches.length === 1) return { ok: true, icon: view(topMatches[0]), candidates: matches.map(view), reason: 'title+rarity' };
    return { ok: false, icon: null, candidates: topMatches.slice(0, 8).map(view), reason: 'ambiguous' };
  }

  function search(query, { limit = 40, type = '' } = {}) {
    const needle = normalize(query);
    return list
      .filter(entry => (!type || entry.type === type) && (!needle || normalize(entry.title).includes(needle)))
      .slice(0, limit)
      .map(view);
  }

  return { resolve, search, size: list.length };
}

/** 合并用户维护的别名表：{ "俗称": ["正式名", ...] } */
export function withAliases(lookup, aliases) {
  const map = aliases && typeof aliases === 'object' ? aliases : {};
  return {
    ...lookup,
    resolve(query, options = {}) {
      const direct = lookup.resolve(query, options);
      if (direct.ok) return direct;
      const raw = map[String(query ?? '').trim()];
      const targets = typeof raw === 'string' ? [raw] : raw;
      if (Array.isArray(targets) && targets.length === 1) {
        const aliasResult = lookup.resolve(targets[0], options);
        if (aliasResult.ok) return { ...aliasResult, reason: 'alias' };
      }
      if (Array.isArray(targets) && targets.length > 1) {
        const candidates = targets.flatMap(target => lookup.resolve(target, options).candidates || []);
        return { ok: false, icon: null, candidates: candidates.slice(0, 8), reason: 'ambiguous' };
      }
      return direct;
    },
  };
}

/** 把俗称追加进 search 字段，让编辑器的本地搜索也能用别名。 */
export function attachAliasesToSearch(entries, aliases) {
  const list = Array.isArray(entries) ? entries : [];
  const map = aliases && typeof aliases === 'object' ? aliases : {};
  const byTitle = new Map();
  for (const entry of list) {
    if (!entry || !entry.title) continue;
    const key = normalize(entry.title);
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(entry);
  }
  for (const [alias, targets] of Object.entries(map)) {
    const wanted = normalize(alias);
    if (!wanted) continue;
    for (const target of Array.isArray(targets) ? targets : [targets]) {
      for (const entry of byTitle.get(normalize(target)) || []) {
        if (!String(entry.search || '').toLowerCase().includes(wanted)) {
          entry.search = `${entry.search || ''} ${wanted}`.trim();
        }
      }
    }
  }
  return list;
}
