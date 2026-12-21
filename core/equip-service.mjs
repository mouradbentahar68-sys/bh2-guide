import fs from 'node:fs';
import path from 'node:path';
import { loadEquipIndex, normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';
import { renderCandidateListCard, renderEquipDetailCard } from './card-renderer.mjs';

const ICON_CDN = 'https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png/';

const TYPE_LABELS = {
  weapon: '武器',
  passiveSkill: '徽章',
  costume: '服装',
  pet: '使魔',
};

function iconKeyOf(img) {
  const raw = String(img ?? '');
  if (!raw || raw === '0' || raw === 'null') return '';
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

function cleanText(text) {
  return String(text || '')
    .replace(/#!ALB\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/#n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createEquipService({ store }) {
  let catalogCache = { mtime: -1, items: [] };

  /**
   * 构建按装备名去重（取最高星级与完整技能条目）的图鉴检索表。
   * 优先使用 public/data/merged.json（含完整面板与技能）；未拉取时降级到 guide-studio/data/equip-index.json。
   */
  function getCatalog() {
    const mergedFile = path.join(store.root, 'public', 'data', 'merged.json');
    if (fs.existsSync(mergedFile)) {
      const stat = fs.statSync(mergedFile);
      if (catalogCache.mtime === stat.mtimeMs && catalogCache.items.length > 0) {
        return catalogCache.items;
      }
      const rows = JSON.parse(fs.readFileSync(mergedFile, 'utf8'));
      const bucketMap = new Map();

      const rankRow = row => {
        const rarity = Number(row?.rarity) || 0;
        const skills = Array.isArray(row?.skills) ? row.skills.length : 0;
        const extra = Array.isArray(row?.extraSkills) ? row.extraSkills.length : 0;
        const validId = Number(row?.id) > 0 || Boolean(row?.isArtificial) ? 1 : 0;
        return rarity * 1000 + validId * 100 + (skills + extra) * 10 + (Number(row?.maxlv) || 0) * 0.01;
      };

      for (const row of rows) {
        if (!row || typeof row !== 'object' || !row.title) continue;
        const normTitle = normalizeEquipName(row.title);
        if (!normTitle) continue;
        // 同一名称且同大类（如 5★/6★/7★ 进化链）合并为最高星级一条；不同大类同名则保留各自条目
        const groupKey = `${normTitle}::${row.type || ''}`;
        const prev = bucketMap.get(groupKey);
        if (!prev || rankRow(row) > rankRow(prev)) {
          bucketMap.set(groupKey, row);
        }
      }

      // 若同一 title 存在多个不同 type 条目，给 displayTitle 加上类型后缀区分
      const titleCount = new Map();
      for (const row of bucketMap.values()) {
        const t = normalizeEquipName(row.title);
        titleCount.set(t, (titleCount.get(t) || 0) + 1);
      }

      const items = [...bucketMap.values()].map(row => {
        const dup = (titleCount.get(normalizeEquipName(row.title)) || 0) > 1;
        const typeTag = row.baseType || TYPE_LABELS[row.type] || row.type || '';
        return {
          ...row,
          imgKey: iconKeyOf(row.img),
          normTitle: normalizeEquipName(row.title),
          displayTitle: dup && typeTag ? `${row.title}（${typeTag}）` : row.title,
        };
      });

      catalogCache = { mtime: stat.mtimeMs, items };
      return items;
    }

    // 降级：未运行 npm run update 时读取轻量 equip-index.json
    if (catalogCache.mtime === 0 && catalogCache.items.length > 0) {
      return catalogCache.items;
    }
    const indexFile = path.join(store.root, 'guide-studio', 'data', 'equip-index.json');
    const idx = loadEquipIndex({ file: indexFile });
    const bucketMap = new Map();
    for (const [key, eq] of Object.entries(idx.equips || {})) {
      const normTitle = normalizeEquipName(eq.title);
      if (!normTitle) continue;
      const groupKey = `${normTitle}::${eq.type || ''}`;
      const prev = bucketMap.get(groupKey);
      if (!prev || (Number(eq.rarity) || 0) > (Number(prev.rarity) || 0)) {
        bucketMap.set(groupKey, {
          ...eq,
          img: key,
          imgKey: key,
          normTitle,
          displayTitle: eq.title,
          skills: [],
        });
      }
    }
    const items = [...bucketMap.values()];
    catalogCache = { mtime: 0, items };
    return items;
  }

  /**
   * 搜索匹配装备候选（支持简称别名 + 名称子串，最多返回 limit=30 条）
   */
  function searchCandidates(rawQuery, { limit = 30 } = {}) {
    const q = normalizeEquipName(rawQuery);
    if (!q) return [];

    const catalog = getCatalog();
    const aliases = store.get().aliases || {};
    const aliasTargetNorms = new Set();

    for (const [alias, targets] of Object.entries(aliases)) {
      const normAlias = normalizeEquipName(alias);
      if (!normAlias) continue;
      if (normAlias === q || normAlias.includes(q)) {
        for (const t of Array.isArray(targets) ? targets : [targets]) {
          const nt = normalizeEquipName(t);
          if (nt) aliasTargetNorms.add(nt);
        }
      }
    }

    const scored = [];
    for (const item of catalog) {
      const pos = item.normTitle.indexOf(q);
      const isExact = item.normTitle === q;
      const isAliasHit = aliasTargetNorms.has(item.normTitle);
      if (pos < 0 && !isAliasHit) continue;

      scored.push({
        item,
        isExact: isExact ? 1 : 0,
        isAlias: isAliasHit ? 1 : 0,
        isPrefix: pos === 0 ? 1 : 0,
        len: item.normTitle.length,
        rarity: Number(item.rarity) || 0,
        id: Number(item.id) || 0,
      });
    }

    scored.sort(
      (a, b) =>
        b.isExact - a.isExact ||
        b.isAlias - a.isAlias ||
        b.isPrefix - a.isPrefix ||
        a.len - b.len ||
        b.rarity - a.rarity ||
        b.id - a.id
    );

    return scored.slice(0, limit).map(s => s.item);
  }

  async function loadIconBuffer(imgKey) {
    if (!imgKey) return null;
    const iconDir = path.join(store.root, 'public', 'icons', 'equips');
    const iconFile = path.join(iconDir, `${imgKey}.png`);
    if (fs.existsSync(iconFile)) {
      try {
        return fs.readFileSync(iconFile);
      } catch {}
    }
    try {
      const res = await fetch(`${ICON_CDN}${imgKey}.png`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 100 && buf[0] === 0x89 && buf[1] === 0x50) {
          fs.mkdirSync(iconDir, { recursive: true });
          fs.writeFileSync(iconFile, buf);
          return buf;
        }
      }
    } catch {}
    return null;
  }

  function formatPlainDetailFallback(item) {
    const typeText = item.baseType || item.part || TYPE_LABELS[item.type] || item.type || '';
    const lines = [`【${item.title}】${item.rarity ? `${item.rarity}★ ` : ''}${typeText}`];
    const stats = [];
    if (item.cost) stats.push(`负重 ${item.cost}`);
    if (item.damageMaxLv) stats.push(`攻击 ${item.damageMaxLv}`);
    if (item.hpMaxLv) stats.push(`生命 ${item.hpMaxLv}`);
    if (item.ammoMaxLv) stats.push(`载弹 ${item.ammoMaxLv}`);
    if (item.fireRateMaxLv) stats.push(`攻速 ${item.fireRateMaxLv}/秒`);
    if (stats.length) lines.push(stats.join('｜'));
    for (const s of item.skills || []) {
      lines.push(`· ${s.title}：${cleanText(s.maxLvDesc || s.desc)}`);
    }
    return lines.join('\n');
  }

  async function renderDetailReply(item) {
    const iconBuf = await loadIconBuffer(item.imgKey);
    const png = renderEquipDetailCard(item, { iconBuf });
    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }
    return { text: formatPlainDetailFallback(item), images: [] };
  }

  function renderCandidateListReply(candidates) {
    const png = renderCandidateListCard(candidates, { maxDisplay: 30 });
    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }
    const lines = [
      '装备查询',
      ...candidates.map((c, i) => `${i + 1}. ${c.displayTitle || c.title}`),
      '输入编号查询对应装备，1分钟内有效',
      '* 单次查询最多显示30条',
    ];
    return { text: lines.join('\n'), images: [] };
  }

  return {
    searchCandidates,
    renderDetailReply,
    renderCandidateListReply,
  };
}
