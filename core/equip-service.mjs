import fs from 'node:fs';
import path from 'node:path';
import { loadEquipIndex, normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';
import { renderCandidateListCard, renderEquipDetailCard } from './card-renderer.mjs';
import {
  buildCharTokens,
  computeFuzzySimilarity,
  isOrderedSubsequence,
  stripConnectors,
} from './fuzzy-match.mjs';

const ICON_CDN = 'https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png/';
const UI_ICON_BASE = 'https://redbean.tech/images/';
const AWAKEN_CDN = 'https://api-1256168079.cos.ap-chengdu.myqcloud.com/images/awaken/';

function readPngSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

const TYPE_LABELS = {
  weapon: '武器',
  passiveSkill: '徽章',
  costume: '服装',
  pet: '使魔',
};

const DAMAGE_LABELS = {
  physic: '物理',
  fire: '火焰',
  snow: '冰霜',
  power: '雷电',
  light: '能量',
  poison: '毒素',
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
        const seriesTag = row.seriesText && row.seriesText !== '无' ? `${row.seriesText}系` : '';
        const dmgTag = DAMAGE_LABELS[row.damageType] || '';
        return {
          ...row,
          imgKey: iconKeyOf(row.img),
          normTitle: normalizeEquipName(row.title),
          bareTitle: stripConnectors(row.title),
          charTokens: buildCharTokens(row.title),
          normMeta: normalizeEquipName([seriesTag, row.baseType, row.part, TYPE_LABELS[row.type], dmgTag].filter(Boolean).join(' ')),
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
          bareTitle: stripConnectors(eq.title),
          charTokens: buildCharTokens(eq.title),
          normMeta: normalizeEquipName([eq.part, TYPE_LABELS[eq.type]].filter(Boolean).join(' ')),
          displayTitle: eq.title,
          skills: [],
        });
      }
    }
    const items = [...bucketMap.values()];
    catalogCache = { mtime: 0, items };
    return items;
  }

  function resolveAliasNorms(tokenNorm, aliases) {
    const out = new Set();
    if (!tokenNorm) return out;
    for (const [alias, targets] of Object.entries(aliases)) {
      const normAlias = normalizeEquipName(alias);
      if (!normAlias) continue;
      if (normAlias === tokenNorm || normAlias.includes(tokenNorm)) {
        for (const t of Array.isArray(targets) ? targets : [targets]) {
          const nt = normalizeEquipName(t);
          if (nt) out.add(nt);
        }
      }
    }
    return out;
  }

  /**
   * 按精确全名（或精确别名）查找单件最高星级装备，供「装备卡 <全名>」与「查询up」使用
   */
  function findExactItem(rawName) {
    const q = normalizeEquipName(rawName);
    if (!q) return null;
    const catalog = getCatalog();
    const aliases = store.get().aliases || {};

    const directHits = catalog.filter(it => it.normTitle === q);
    if (directHits.length > 0) {
      directHits.sort((a, b) => (Number(b.rarity) || 0) - (Number(a.rarity) || 0));
      return directHits[0];
    }

    for (const [alias, targets] of Object.entries(aliases)) {
      if (normalizeEquipName(alias) === q) {
        const targetNorms = new Set((Array.isArray(targets) ? targets : [targets]).map(normalizeEquipName));
        const aliasHits = catalog.filter(it => targetNorms.has(it.normTitle));
        if (aliasHits.length > 0) {
          aliasHits.sort((a, b) => (Number(b.rarity) || 0) - (Number(a.rarity) || 0));
          return aliasHits[0];
        }
      }
    }
    return null;
  }

  /**
   * 搜索匹配装备候选：
   * - 支持单词搜索（名称子串 + 简称别名 + 系列/武器类别）
   * - 支持空格分隔的多条件组合检索（如「角色系 喷雾 希露」），每个词均须命中名称、别名或系列/类别属性
   */
  function searchCandidates(rawQuery, { limit = 30 } = {}) {
    const rawTokens = String(rawQuery || '').trim().split(/\s+/).filter(Boolean);
    const tokens = rawTokens.map(normalizeEquipName).filter(Boolean);
    if (tokens.length === 0) return [];

    const catalog = getCatalog();
    const aliases = store.get().aliases || {};

    if (tokens.length === 1) {
      const q = tokens[0];
      const qBare = stripConnectors(rawTokens[0]);
      const aliasTargetNorms = resolveAliasNorms(q, aliases);
      const scored = [];
      for (const item of catalog) {
        const pos = item.normTitle.indexOf(q);
        const isExact = item.normTitle === q;
        const isAliasHit = aliasTargetNorms.has(item.normTitle);
        const isBareHit = pos < 0 && qBare.length >= 2 && (item.bareTitle || '').includes(qBare);
        const isSubseqHit =
          pos < 0 && !isBareHit && qBare.length >= 3 && isOrderedSubsequence(qBare, item.bareTitle || '');
        const isMetaHit = (item.normMeta || '').includes(q);
        if (pos < 0 && !isAliasHit && !isBareHit && !isSubseqHit && !isMetaHit) continue;

        scored.push({
          item,
          isExact: isExact ? 1 : 0,
          isAlias: isAliasHit ? 1 : 0,
          isTitle: pos >= 0 ? 1 : 0,
          isBare: isBareHit ? 1 : 0,
          isSubseq: isSubseqHit ? 1 : 0,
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
          b.isTitle - a.isTitle ||
          b.isBare - a.isBare ||
          b.isSubseq - a.isSubseq ||
          b.isPrefix - a.isPrefix ||
          a.len - b.len ||
          b.rarity - a.rarity ||
          b.id - a.id,
      );
      return scored.slice(0, limit).map(s => s.item);
    }

    // 多词 AND 组合筛选（如：角色系 喷雾 希露）
    const tokenAliases = tokens.map(tok => resolveAliasNorms(tok, aliases));
    const scored = [];

    for (const item of catalog) {
      let allMatched = true;
      let titleHits = 0;
      const meta = item.normMeta || '';

      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const inTitle = item.normTitle.includes(tok) || tokenAliases[i].has(item.normTitle);
        const inMeta = meta.includes(tok);
        if (!inTitle && !inMeta) {
          allMatched = false;
          break;
        }
        if (inTitle) titleHits += 1;
      }
      if (!allMatched) continue;

      scored.push({
        item,
        titleHits,
        rarity: Number(item.rarity) || 0,
        len: item.normTitle.length,
        id: Number(item.id) || 0,
      });
    }

    scored.sort(
      (a, b) =>
        b.titleHits - a.titleHits ||
        b.rarity - a.rarity ||
        a.len - b.len ||
        b.id - a.id,
    );

    return scored.slice(0, limit).map(s => s.item);
  }

  /**
   * 错别字 / 同音字 / 模糊音 / 漏字近似候选推荐（当精确/子串搜索无结果时兜底触发）
   */
  function suggestFuzzyCandidates(rawQuery, { limit = 10 } = {}) {
    const qTokens = buildCharTokens(rawQuery);
    if (qTokens.length < 2) return [];

    const catalog = getCatalog();
    const aliases = store.get().aliases || {};
    const aliasTokensList = Object.entries(aliases).map(([alias, targets]) => ({
      tokens: buildCharTokens(alias),
      targetNorms: new Set((Array.isArray(targets) ? targets : [targets]).map(normalizeEquipName)),
    }));

    const minScore = qTokens.length === 2 ? 0.76 : qTokens.length === 3 ? 0.66 : 0.60;
    const scored = [];

    for (const item of catalog) {
      let best = computeFuzzySimilarity(qTokens, item.charTokens || []);
      for (const al of aliasTokensList) {
        if (al.targetNorms.has(item.normTitle) && al.tokens.length >= 2) {
          const alSim = computeFuzzySimilarity(qTokens, al.tokens);
          if (alSim > best) best = alSim;
        }
      }
      if (best < minScore) continue;
      scored.push({
        item,
        score: best,
        rarity: Number(item.rarity) || 0,
        lenDiff: Math.abs((item.charTokens?.length || 0) - qTokens.length),
      });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.lenDiff - b.lenDiff ||
        b.rarity - a.rarity,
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

  async function loadUiAssetBuffer(relPath) {
    if (!relPath) return null;
    const uiDir = path.join(store.root, 'cache', 'ui-icons');
    const localFile = path.join(uiDir, relPath.replace(/\//g, '_'));
    if (fs.existsSync(localFile)) {
      try {
        return fs.readFileSync(localFile);
      } catch {}
    }
    try {
      const res = await fetch(`${UI_ICON_BASE}${relPath}`, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 40 && buf[0] === 0x89 && buf[1] === 0x50) {
          fs.mkdirSync(uiDir, { recursive: true });
          fs.writeFileSync(localFile, buf);
          return buf;
        }
      }
    } catch {}
    return null;
  }

  function getPetChipMap() {
    const map = {};
    for (const item of getCatalog()) {
      if (item.type === 'pet' && item.chip?.title && item.title) {
        map[item.chip.title] = item.title;
      }
    }
    return map;
  }

  async function loadAwakenPoster(item) {
    const posters = Array.isArray(item.posters) ? item.posters : [];
    const poster =
      (Number(item.posterId) > 0 && posters.find(p => Number(p?.id) === Number(item.posterId))) ||
      posters[0] ||
      null;
    if (!poster) return null;

    const figKey = String(poster.figure || (Number(poster.id) > 0 ? 1000 + Number(poster.id) : '')).trim();
    if (!figKey) return { poster, buf: null, size: null };

    const awakenDir = path.join(store.root, 'cache', 'awaken');
    // 兼容 server.mjs 已缓存的 `${poster.id}.png` 与按 figure 命名的文件
    const candidates = [
      Number(poster.id) > 0 ? path.join(awakenDir, `${poster.id}.png`) : '',
      path.join(awakenDir, `fig_${figKey}.png`),
    ].filter(Boolean);

    for (const f of candidates) {
      if (fs.existsSync(f)) {
        try {
          const buf = fs.readFileSync(f);
          const size = readPngSize(buf);
          if (size) return { poster, buf, size };
        } catch {}
      }
    }

    try {
      const res = await fetch(`${AWAKEN_CDN}${figKey}.png`, {
        headers: { Referer: 'https://redbean.tech/', 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const size = readPngSize(buf);
        if (size) {
          const saveTarget = candidates[0] || path.join(awakenDir, `fig_${figKey}.png`);
          fs.mkdirSync(awakenDir, { recursive: true });
          fs.writeFileSync(saveTarget, buf);
          return { poster, buf, size };
        }
      }
    } catch {}
    return { poster, buf: null, size: null };
  }

  async function renderDetailReply(item) {
    const itemDmg = item.damageType && item.damageType !== 'none' ? item.damageType : '';
    const dmgTypes = [...new Set(
      [itemDmg, ...(item.skills || []).map(s => s?.damageType)].filter(dt => dt && dt !== 'none'),
    )];

    const awakenMats = Array.isArray(item.awakenFormula)
      ? item.awakenFormula.filter(m => m && m.img).slice(0, 6)
      : [];

    const [iconBuf, starBuf, seriesBuf, posterArt, matBufs, dmgBufList] = await Promise.all([
      loadIconBuffer(item.imgKey),
      loadUiAssetBuffer('star-full.png'),
      item.seriesId ? loadUiAssetBuffer(`icons/SeriesNo/${item.seriesId}.png`) : Promise.resolve(null),
      loadAwakenPoster(item),
      Promise.all(awakenMats.map(m => loadIconBuffer(iconKeyOf(m.img)))),
      Promise.all(dmgTypes.map(dt => loadUiAssetBuffer(`icons/Type/${dt}.png`))),
    ]);

    const elementBufs = {};
    dmgTypes.forEach((dt, idx) => {
      if (dmgBufList[idx]) elementBufs[dt] = dmgBufList[idx];
    });

    const png = renderEquipDetailCard(item, {
      iconBuf,
      starBuf,
      seriesBuf,
      elementBufs,
      awakenMatBufs: matBufs.filter(Boolean),
      posterArt,
    });
    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }
    return { text: formatPlainDetailFallback(item), images: [] };
  }

  function renderCandidateListReply(candidates, { headerTitle = '装备查询' } = {}) {
    const png = renderCandidateListCard(candidates, { maxDisplay: 30, headerTitle });
    if (png) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }
    const lines = [
      headerTitle,
      ...candidates.map((c, i) => `${i + 1}. ${c.displayTitle || c.title}`),
      '输入编号查询对应装备，1分钟内有效',
      '* 单次查询最多显示30条',
    ];
    return { text: lines.join('\n'), images: [] };
  }

  return {
    getCatalog,
    findExactItem,
    getPetChipMap,
    searchCandidates,
    suggestFuzzyCandidates,
    renderDetailReply,
    renderCandidateListReply,
  };
}
