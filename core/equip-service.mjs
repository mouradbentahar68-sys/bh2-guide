import fs from 'node:fs';
import path from 'node:path';
import {
  loadEquipIndex,
  normalizeEquipName,
  resolveEquip,
  searchEquips,
} from '../guide-studio/data/equip-lookup.mjs';

const TYPE_LABELS = {
  weapon: '武器',
  passiveSkill: '徽章',
  costume: '服装',
  pet: '使魔',
};

const SOURCE_CODE_LABELS = {
  A: '公主祈愿（全神）',
  B: '魔女祈愿限定',
  C: '绝版联动',
  D: '垃圾屋（共鸣屋）',
  E: '琳琅屋 / 虚轴之庭',
  F: '空想神话（任务免费肝）',
  G: '魔法少女 / 联动祈愿',
};

const DAMAGE_LABELS = {
  physic: '物理',
  fire: '火焰',
  snow: '冰霜',
  power: '雷电',
  light: '能量/光',
  poison: '毒素',
  none: '无属性',
};

function iconKeyOf(img) {
  const raw = String(img ?? '');
  if (!raw || raw === '0' || raw === 'null') return '';
  return raw.length < 4 ? raw.padStart(3, '0') : raw;
}

function cleanDesc(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, '')
    .replace(/#n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createEquipService({ store }) {
  let equipIndex = null;
  let mergedCache = { mtime: 0, byKey: new Map(), byTitle: new Map(), available: false };

  function getIndex() {
    if (!equipIndex) {
      const indexFile = path.join(store.root, 'guide-studio', 'data', 'equip-index.json');
      equipIndex = loadEquipIndex({ file: indexFile });
    }
    return equipIndex;
  }

  function getMergedMap() {
    const mergedFile = path.join(store.root, 'public', 'data', 'merged.json');
    if (!fs.existsSync(mergedFile)) {
      return { available: false, byKey: new Map(), byTitle: new Map() };
    }
    const stat = fs.statSync(mergedFile);
    if (mergedCache.available && mergedCache.mtime === stat.mtimeMs) {
      return mergedCache;
    }
    const rows = JSON.parse(fs.readFileSync(mergedFile, 'utf8'));
    const byKey = new Map();
    const byTitle = new Map();

    const rankRow = row => {
      const rarity = Number(row?.rarity) || 0;
      const skills = Array.isArray(row?.skills) ? row.skills.length : 0;
      const hasValidId = Number(row?.id) > 0 || Boolean(row?.isArtificial) ? 1 : 0;
      return rarity * 100 + hasValidId * 20 + skills;
    };

    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const key = iconKeyOf(row.img);
      if (key) {
        const prev = byKey.get(key);
        if (!prev || rankRow(row) > rankRow(prev)) byKey.set(key, row);
      }
      const normTitle = normalizeEquipName(row.title);
      if (normTitle) {
        const prev = byTitle.get(normTitle);
        if (!prev || rankRow(row) > rankRow(prev)) byTitle.set(normTitle, row);
      }
    }

    mergedCache = { mtime: stat.mtimeMs, byKey, byTitle, available: true };
    return mergedCache;
  }

  function findShopSources(title, data) {
    const tags = [];
    const norm = normalizeEquipName(title);

    // 1. exchange.json 分档
    for (const tier of data.exchange?.tiers || []) {
      for (const [name] of tier.items || []) {
        if (normalizeEquipName(name) === norm) {
          tags.push(`垃圾屋 ${tier.tag}（${tier.name}）`);
        }
      }
      if (Array.isArray(tier.group?.[1])) {
        for (const [name] of tier.group[1]) {
          if (normalizeEquipName(name) === norm) {
            tags.push(`垃圾屋 ${tier.tag}（${tier.group[0]}）`);
          }
        }
      }
    }

    // 2. shops.json 来源补充
    for (const src of Object.values(data.shops?.sources || {})) {
      if (!Array.isArray(src?.items)) continue;
      if (src.items.some(item => normalizeEquipName(item) === norm)) {
        if (!tags.some(t => t.startsWith(src.label))) {
          tags.push(`${src.label}可换`);
        }
      }
    }
    return tags;
  }

  function lookup(rawQuery) {
    const query = String(rawQuery || '').trim();
    if (!query) return { ok: false, reason: 'empty' };

    const data = store.get();
    const index = getIndex();
    const resolved = resolveEquip(query, {
      index,
      aliases: { aliases: data.aliases },
    });

    if (!resolved.ok) {
      if (resolved.reason === 'ambiguous') {
        return {
          ok: false,
          reason: 'ambiguous',
          query,
          candidates: resolved.candidates,
        };
      }
      const fuzzy = searchEquips(query, { limit: 6, index });
      if (fuzzy.length === 1) {
        return enrich(fuzzy[0], 'fuzzy', data);
      }
      return {
        ok: false,
        reason: 'not_found',
        query,
        candidates: fuzzy,
      };
    }

    return enrich(resolved.equip, resolved.reason, data);
  }

  function enrich(equip, matchReason, data) {
    const merged = getMergedMap();
    const detail = merged.byKey.get(String(equip.key)) || merged.byTitle.get(normalizeEquipName(equip.title)) || null;
    const profile = data.profiles?.[String(equip.key)] ||
      Object.values(data.profiles || {}).find(
        p => Array.isArray(p.aliases) && p.aliases.includes(String(equip.key))
      ) || null;

    const shopSources = [
      ...findShopSources(equip.title, data),
      ...(profile?.full && profile.full !== equip.title ? findShopSources(profile.full, data) : []),
    ];
    if (profile?.source && SOURCE_CODE_LABELS[profile.source]) {
      shopSources.unshift(SOURCE_CODE_LABELS[profile.source]);
    }
    const uniqueSources = [...new Set(shopSources)];

    return {
      ok: true,
      matchReason,
      equip,
      detail,
      mergedAvailable: merged.available,
      profile,
      sources: uniqueSources,
    };
  }

  function formatLookupReply(rawQuery) {
    const res = lookup(rawQuery);
    if (!res.ok) {
      if (res.reason === 'empty') {
        return '用法：/查 <装备名或俗称>，例如：/查 水瓶β、/查 雷鸣、/查 黑星';
      }
      if (res.reason === 'ambiguous') {
        const list = res.candidates
          .map(c => `· ${c.title}（${c.rarity}★ ${TYPE_LABELS[c.type] || c.type}，编号:${c.key}）`)
          .join('\n');
        return `「${res.query}」存在多件同星级装备，请用更精确的名称：\n${list}`;
      }
      if (res.candidates?.length) {
        const list = res.candidates
          .map(c => `· ${c.title}（${c.rarity}★ ${c.part || TYPE_LABELS[c.type] || c.type}）`)
          .join('\n');
        return `没精确找到「${res.query}」，你是不是在找：\n${list}`;
      }
      return `未找到装备「${res.query}」，可换个简称或检查错别字再试。`;
    }

    const { equip, detail, mergedAvailable, profile, sources } = res;
    const typeText = equip.part || TYPE_LABELS[equip.type] || equip.type;
    const lines = [];
    const shortTag = profile?.short && profile.short !== equip.title ? `（常用简称：${profile.short}）` : '';
    lines.push(`【${equip.title}】${equip.rarity ? `${equip.rarity}★` : ''} ${typeText}${shortTag}`);

    if (detail) {
      const stats = [];
      if (detail.cost) stats.push(`负重 ${detail.cost}`);
      if (detail.damageMaxLv) stats.push(`满级攻击 ${detail.damageMaxLv}`);
      if (detail.ammoMaxLv) stats.push(`载弹 ${detail.ammoMaxLv}`);
      if (detail.fireRateMaxLv) stats.push(`攻速 ${detail.fireRateMaxLv}/s`);
      if (detail.hpMaxLv) stats.push(`满级生命 ${detail.hpMaxLv}`);
      if (detail.damageType && DAMAGE_LABELS[detail.damageType] && detail.damageType !== 'none') {
        stats.push(`属性 ${DAMAGE_LABELS[detail.damageType]}`);
      }
      if (stats.length) lines.push(`面板：${stats.join('｜')}`);
    }

    if (sources.length) {
      lines.push(`获取：${sources.join(' / ')}`);
    }

    if (detail?.skills?.length) {
      lines.push('技能（满级括号内为满破）：');
      for (const skill of detail.skills.slice(0, 4)) {
        const desc = cleanDesc(skill.maxLvDesc || skill.desc);
        lines.push(`· ${skill.title}：${desc}`);
      }
    } else if (!mergedAvailable) {
      lines.push('（提示：当前尚未拉取完整技能库 merged.json，本地运行 npm run update -- --data-only 后即可查看完整技能数值）');
    }

    return lines.join('\n');
  }

  return { lookup, formatLookupReply };
}
