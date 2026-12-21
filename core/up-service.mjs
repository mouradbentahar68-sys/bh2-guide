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
  let memCache = { at: 0, pools: null };

  async function loadPools({ force = false } = {}) {
    const now = Date.now();
    if (!force && memCache.pools && now - memCache.at < CACHE_TTL_MS) {
      return memCache.pools;
    }

    if (!force && fs.existsSync(cacheFile)) {
      try {
        const stat = fs.statSync(cacheFile);
        if (now - stat.mtimeMs < CACHE_TTL_MS) {
          const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
          if (parsed && typeof parsed === 'object') {
            memCache = { at: stat.mtimeMs, pools: parsed };
            return parsed;
          }
        }
      } catch {}
    }

    const pools = {};
    await Promise.all(
      UP_POOLS.map(async p => {
        const res = await fetchImpl(`https://redbean.tech/list/auto/${p.code}`, {
          signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(10000) : undefined,
        });
        if (!res.ok) throw new Error(`UP 数据源 HTTP ${res.status}`);
        const arr = await res.json();
        pools[p.code] = Array.isArray(arr) ? arr : [];
      }),
    );

    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(pools), 'utf8');
    } catch {}

    memCache = { at: now, pools };
    return pools;
  }

  async function queryUpHistory(rawName, { force = false } = {}) {
    const q = String(rawName || '').trim();
    if (!q) {
      return { text: '用法：查询up <装备名>，例如：查询up 希露的瞬身水晶', images: [] };
    }

    // 优先解析精确装备名或别名，便于输入简称也能查 UP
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

    let pools;
    try {
      pools = await loadPools({ force });
    } catch (err) {
      return { text: `获取 UP 记录失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
    }

    const normTarget = normalizeEquipName(targetTitle);
    const records = [];
    const matchedTitles = new Set();

    for (const p of UP_POOLS) {
      const list = pools[p.code] || [];
      for (const row of list) {
        if (!Array.isArray(row?.data)) continue;
        const hitName = row.data.find(name => normalizeEquipName(name) === normTarget);
        if (hitName) {
          matchedTitles.add(hitName);
          records.push({
            poolCode: p.code,
            poolLabel: p.label,
            startDate: String(row.startTime || '').slice(0, 10),
            endDate: String(row.endTime || '').slice(0, 10),
            startTime: String(row.startTime || ''),
            endTime: String(row.endTime || ''),
            mates: row.data.filter(n => normalizeEquipName(n) !== normTarget).slice(0, 5),
          });
        }
      }
    }

    if (records.length === 0) {
      // 若精确名没查到，提示候选装备名
      const suggestions = equipService
        ? equipService
            .searchCandidates(q, { limit: 6 })
            .map(item => item.title)
            .filter((v, i, a) => a.indexOf(v) === i)
        : [];
      const hint = suggestions.length > 0 ? `\n相近装备：${suggestions.join('、')}` : '';
      return {
        text: `未查到「${targetTitle}」的祈愿 UP 记录（仅收录公主/魔女/魔法少女/使魔祈愿神器）。${hint}`,
        images: [],
      };
    }

    records.sort((a, b) => b.startTime.localeCompare(a.startTime));
    const displayTitle = [...matchedTitles][0] || targetTitle;
    const latestEnd = records[0].endDate ? new Date(`${records[0].endDate}T23:59:59+08:00`).getTime() : 0;
    const now = Date.now();
    let daysAgoText = '';
    if (latestEnd) {
      if (latestEnd >= now) {
        daysAgoText = '当期正在 UP 中';
      } else {
        const days = Math.max(1, Math.floor((now - latestEnd) / 86400000));
        daysAgoText = `距上次 UP 结束约 ${days} 天`;
      }
    }

    const png = renderUpHistoryCard({
      title: displayTitle,
      totalCount: records.length,
      daysAgoText,
      records: records.slice(0, 12),
    });

    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }

    const lines = [
      `【${displayTitle} · 祈愿 UP 记录】共 ${records.length} 次${daysAgoText ? `（${daysAgoText}）` : ''}`,
      ...records.slice(0, 8).map(r => `· [${r.poolLabel}] ${r.startDate} ~ ${r.endDate}`),
    ];
    return { text: lines.join('\n'), images: [] };
  }

  return { queryUpHistory, loadPools };
}
