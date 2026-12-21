import fs from 'node:fs';
import path from 'node:path';
import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';
import { renderUpHistoryCard } from './card-renderer.mjs';

const UP_POOLS = [
  { code: 'high', label: '公主祈愿' },
  { code: 'custom', label: '魔女祈愿' },
  { code: 'special', label: '魔法少女' },
  { code: 'pet', label: '使魔祈愿' },
];

const CACHE_TTL_MS = 6 * 3600 * 1000; // 6 小时缓存

export function createUpService({
  root,
  equipService,
  cacheFile = path.join(root, 'cache', 'up-history.json'),
  fetchImpl = globalThis.fetch,
} = {}) {
  let memCache = { at: 0, doc: null };

  async function loadPools({ force = false } = {}) {
    const now = Date.now();
    if (!force && memCache.doc && now - memCache.at < CACHE_TTL_MS) {
      return memCache.doc;
    }

    if (!force && fs.existsSync(cacheFile)) {
      try {
        const stat = fs.statSync(cacheFile);
        if (now - stat.mtimeMs < CACHE_TTL_MS) {
          const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
          // 兼容新结构 { pools, petMap }；若为旧结构（无 petMap）则重新拉取一次
          if (parsed?.pools && parsed?.petMap) {
            memCache = { at: stat.mtimeMs, doc: parsed };
            return parsed;
          }
        }
      } catch {}
    }

    const pools = {};
    let remotePetMap = {};
    await Promise.all([
      ...UP_POOLS.map(async p => {
        const res = await fetchImpl(`https://redbean.tech/list/auto/${p.code}`, {
          signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(10000) : undefined,
        });
        if (!res.ok) throw new Error(`UP 数据源 HTTP ${res.status}`);
        const arr = await res.json();
        pools[p.code] = Array.isArray(arr) ? arr : [];
      }),
      (async () => {
        try {
          const pmRes = await fetchImpl('https://api.redbean.tech/illustrate/pet-map', {
            signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
          });
          if (pmRes?.ok) {
            const pm = await pmRes.json();
            if (pm && typeof pm === 'object') remotePetMap = pm;
          }
        } catch {}
      })(),
    ]);

    const doc = { pools, petMap: remotePetMap };
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(doc), 'utf8');
    } catch {}

    memCache = { at: now, doc };
    return doc;
  }

  async function queryUpHistory(rawName, { force = false } = {}) {
    const q = String(rawName || '').trim();
    if (!q) {
      return { text: '用法：查询up <装备名>，例如：查询up 希露的瞬身水晶', images: [] };
    }

    let targetTitle = q;
    if (equipService) {
      const exact = equipService.findExactItem(q);
      if (exact) {
        targetTitle = exact.title;
      } else {
        const cands = equipService.searchCandidates(q, { limit: 5 });
        if (cands.length === 1) {
          targetTitle = cands[0].title;
        }
      }
    }

    let doc;
    try {
      doc = await loadPools({ force });
    } catch (err) {
      return { text: `获取 UP 记录失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
    }

    // 合并本地 merged.json 的使魔碎片映射与远端 pet-map（双向关联：使魔名 <-> 合成素材名）
    const localChipToPet = equipService?.getPetChipMap ? equipService.getPetChipMap() : {};
    const chipToPet = { ...localChipToPet, ...(doc.petMap || {}) };

    const normTarget = normalizeEquipName(targetTitle);
    const equivNorms = new Set([normTarget]);
    let canonicalPetName = '';

    for (const [chipName, petName] of Object.entries(chipToPet)) {
      const nc = normalizeEquipName(chipName);
      const np = normalizeEquipName(petName);
      if (nc === normTarget || np === normTarget) {
        if (nc) equivNorms.add(nc);
        if (np) equivNorms.add(np);
        if (petName) canonicalPetName = petName;
      }
    }

    const records = [];
    const matchedTitles = new Set();

    for (const p of UP_POOLS) {
      const list = doc.pools[p.code] || [];
      for (const row of list) {
        if (!Array.isArray(row?.data)) continue;
        const hitRaw = row.data.find(name => equivNorms.has(normalizeEquipName(name)));
        if (hitRaw) {
          const prettyHit = chipToPet[hitRaw] || hitRaw;
          matchedTitles.add(prettyHit);
          const mates = row.data
            .filter(n => !equivNorms.has(normalizeEquipName(n)))
            .map(n => chipToPet[n] || n)
            .slice(0, 5);
          records.push({
            poolCode: p.code,
            poolLabel: p.label,
            startDate: String(row.startTime || '').slice(0, 10),
            endDate: String(row.endTime || '').slice(0, 10),
            startTime: String(row.startTime || ''),
            endTime: String(row.endTime || ''),
            mates,
          });
        }
      }
    }

    if (records.length === 0) {
      let candidates = equipService ? equipService.searchCandidates(q, { limit: 6 }) : [];
      if (candidates.length === 0 && equipService?.suggestFuzzyCandidates) {
        candidates = equipService.suggestFuzzyCandidates(q, { limit: 6 });
      }
      const suggestions = candidates
        .map(item => item.title)
        .filter(t => normalizeEquipName(t) !== normTarget)
        .filter((v, i, a) => a.indexOf(v) === i);
      const hint = suggestions.length > 0 ? `\n你是不是要找：${suggestions.join('、')}` : '';
      return {
        text: `未查到「${targetTitle}」的祈愿 UP 记录（仅收录公主/魔女/魔法少女/使魔祈愿池）。${hint}`,
        images: [],
      };
    }

    // 按起始时间升序合并同一祈愿池相邻切片（与红豆站 uplist 合并连续天一致），再按倒序展示
    records.sort((a, b) => a.poolCode.localeCompare(b.poolCode) || a.startTime.localeCompare(b.startTime));
    const mergedRecords = [];
    for (const r of records) {
      const prev = mergedRecords[mergedRecords.length - 1];
      if (
        prev &&
        prev.poolCode === r.poolCode &&
        new Date(`${r.startDate}T00:00:00Z`) - new Date(`${prev.endDate}T00:00:00Z`) <= 86400000
      ) {
        if (r.endDate > prev.endDate) {
          prev.endDate = r.endDate;
          prev.endTime = r.endTime;
        }
        prev.mates = [...new Set([...prev.mates, ...r.mates])].slice(0, 5);
      } else {
        mergedRecords.push({ ...r });
      }
    }
    mergedRecords.sort((a, b) => b.startTime.localeCompare(a.startTime));

    const displayTitle = canonicalPetName || [...matchedTitles][0] || targetTitle;
    const latestEnd = mergedRecords[0].endDate
      ? new Date(`${mergedRecords[0].endDate}T23:59:59+08:00`).getTime()
      : 0;
    const now = Date.now();
    let daysAgoText = '';
    if (latestEnd) {
      if (latestEnd >= now) {
        daysAgoText = '当期正在 UP 中';
      } else {
        const days = Math.max(1, Math.floor((now - latestEnd) / 86400000));
        daysAgoText = `距上次 UP 约 ${days} 天`;
      }
    }

    const png = renderUpHistoryCard({
      title: displayTitle,
      totalCount: mergedRecords.length,
      daysAgoText,
      records: mergedRecords.slice(0, 12),
    });

    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }

    const lines = [
      `【${displayTitle} · 祈愿 UP 记录】共 ${mergedRecords.length} 次${daysAgoText ? `（${daysAgoText}）` : ''}`,
      ...mergedRecords.slice(0, 8).map(r => `· [${r.poolLabel}] ${r.startDate} ~ ${r.endDate}`),
    ];
    return { text: lines.join('\n'), images: [] };
  }

  return { queryUpHistory, loadPools };
}
