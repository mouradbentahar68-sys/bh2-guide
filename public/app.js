import { drawEquipCard } from './card.js';
import { initImageSearch } from './image-search.js';
import { calcWithBuffs, stableFlags, burstFlags, MAX_BREAKS, A03_BREAKS, A03_UID } from './calibrated.js';
const TYPE_LABEL = { weapon: '武器', passiveSkill: '徽章', costume: '服装', pet: '使魔' };
const DAMAGE_LABEL = { physic: '物理', fire: '火焰', snow: '冰霜', power: '雷电', light: '光', poison: '毒', none: '无' };
const ELEMENTAL = new Set(['fire', 'snow', 'power', 'light', 'poison']);
const TYPES = [['all', '全部'], ['weapon', '武器'], ['passiveSkill', '徽章'], ['costume', '服装'], ['pet', '使魔']];
const NUM_KEYS = [
  'uid', 'id', 'rarity', 'cost', 'maxlv', 'damageBase', 'damageAdd', 'damageMaxLv',
  'ammoBase', 'ammoAdd', 'ammoMaxLv', 'fireRateBase', 'fireRateAdd', 'fireRateMaxLv',
  'countDownTimeBase', 'countDownTimeAdd', 'countDownTimeMaxLv', 'hpBase', 'hpAdd', 'hpMaxLv',
  'criticalRate', 'multiShootLineNum', 'posterId', 'seriesId', 'limitedNumber',
];
const BUFFS = [
  { key: 'all', label: '全伤害' },
  { key: 'physic', label: '物理伤害' },
  { key: 'element', label: '元素伤害' },
  { key: 'weaponType', label: '武器类型' },
  { key: 'dealt', label: '造成伤害' },
  { key: 'vulnerable', label: '敌人易伤' },
  { key: 'desperate', label: '濒死爆发' },
  { key: 'critDmg', label: '暴击伤害' },
  { key: 'critRate', label: '额外暴击率' },
  { key: 'speed', label: '攻速' },
  { key: 'reduce', label: '敌人减伤' },
  { key: 'atk', label: '武器攻击' },
];
const CHARACTER_SKILLS = [
  { label: '狂热温泉 · 攻速', cat: 'speed', value: 60, uptime: 16.7, unit: '%', enabled: true },
  { label: '狂热温泉 · 火箭攻击', cat: 'weaponType', value: 200, uptime: 16.7, unit: '%', enabled: true },
  { label: '冲击链接 · 武器攻击', cat: 'atk', value: 100, uptime: 100, unit: '%', enabled: true },
  { label: '浮云链接 · 全伤', cat: 'all', value: 10, uptime: 100, unit: '%', enabled: true },
  { label: '无序链接 · 固定攻击', cat: 'flatAtk', value: 200, uptime: 100, unit: '点', enabled: true },
  { label: '无序链接 · 步枪载弹', cat: 'ammo', value: 30, uptime: 100, unit: '%', enabled: true },
];
const DEFAULT_TRAITS = { '暴怒': 4, '爆裂': 7, '迅手': 4, '神行': 3, '铁骨': 2, '怒雷': 3, '秘法': 1, '烈焰': 2, '寒冰': 1, '斩钢': 3, '猛毒': 1 };
const TRAIT_CATS = [
  [/裁决/, 'all'], [/暴怒/, 'critRate'], [/爆裂/, 'critDmg'], [/迅手/, 'speed'],
  [/怒雷/, 'power'], [/寒冰/, 'snow'], [/烈焰/, 'fire'], [/斩钢/, 'physic'],
  [/猛毒/, 'poison'], [/秘法/, 'power'],
];
const LS_KEY = 'bh2-tool-v1';
const THEME_KEY = 'bh2-theme';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function n(value) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function trimZeros(str) {
  return String(str).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
function fmtInt(value) {
  return Math.round(n(value)).toLocaleString('zh-CN');
}
function fmtDec(value, digits = 2) {
  return trimZeros(n(value).toFixed(digits));
}
function fmtPct(value, digits = 1) {
  return `${trimZeros(n(value).toFixed(digits))}%`;
}
function fmtDmg(value) {
  const v = n(value);
  if (v <= 0) return '0';
  if (v < 1e4) return fmtInt(v);
  const units = [[1e20, '垓'], [1e16, '京'], [1e12, '兆'], [1e8, '亿'], [1e4, '万']];
  for (const [base, unit] of units) {
    if (v >= base) {
      const x = v / base;
      const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
      return trimZeros(x.toFixed(digits)) + unit;
    }
  }
  return fmtInt(v);
}
function factor(percent) {
  return `×${(1 + n(percent) / 100).toFixed(2)}`;
}
function iconSrc(img) {
  const raw = String(img ?? '');
  if (!raw || raw === '0') return null;
  const name = raw.length < 4 ? raw.padStart(3, '0') : raw;
  return {
    local: `/icons/equips/${name}.png`,
    remote: `https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png/${name}.png`,
  };
}
function imgTag(item, cls = '') {
  const src = iconSrc(item && item.img);
  if (!src) return `<span class="${cls}" aria-hidden="true"></span>`;
  return `<img class="${cls}" src="${src.local}" data-remote="${src.remote}" alt="" loading="lazy" decoding="async">`;
}
function cleanText(value) {
  return esc(value).replace(/#n/g, '<br>').replace(/#!ALB\([^)]*\)/g, '');
}
// 装备在某等级的数值。游戏里攻击/生命是舍去小数（不是四舍五入）；
// 满级时直接用数据里存的满级值（如 damageMaxLv），这是游戏给的权威值。
const STAT_KEYS = {
  damage: ['damageBase', 'damageAdd', 'damageMaxLv', true],
  hp: ['hpBase', 'hpAdd', 'hpMaxLv', true],
  ammo: ['ammoBase', 'ammoAdd', 'ammoMaxLv', false],
  fireRate: ['fireRateBase', 'fireRateAdd', 'fireRateMaxLv', false],
};
function itemStat(item, kind, lv) {
  const [baseKey, addKey, maxKey, integer] = STAT_KEYS[kind];
  const cap = Math.max(1, Math.round(n(item.maxlv) || 1));
  const level = clamp(Math.round(n(lv) || cap), 1, cap);
  if (level === cap && n(item[maxKey]) > 0) return n(item[maxKey]);
  const value = statAt(item[baseKey], item[addKey], item.maxlv, level);
  return integer ? Math.floor(value + 1e-6) : value;
}
function statAt(base, add, maxlv, lv) {
  const cap = Math.max(1, Math.round(n(maxlv) || n(lv) || 1));
  const level = clamp(Math.round(n(lv) || cap), 1, cap);
  return n(base) + n(add) * (level - 1);
}

const state = {
  items: [],
  byUid: new Map(),
  byId: new Map(),
  version: '',
  tab: 'dex',
  dex: { q: '', type: 'all', rarity: 'all', baseType: 'all', series: 'all', sort: 'rarity', shown: 120, owned: false },
  picker: { kind: 'weapon', index: 0, q: '', shown: 80, owned: true },
  loadout: {
    weapons: [null, null, null], badges: [null, null, null], costume: null, pet: null,
    backup: { weapons: [null, null, null], badges: [null, null, null], costume: null, pet: null },
    granted: { active: null, passives: [null, null, null] },
    levels: {}, mults: {},
    locks: {},
  },
  buffs: Object.fromEntries(BUFFS.map(b => [b.key, 0])),
  loadoutName: '配装 1',
  weightLimit: 288,
  traits: {},
  traitDefs: [],
  characterSkills: CHARACTER_SKILLS.map(s => ({ ...s })),
  inventory: [],
  ownedByTitle: new Map(),
  loadouts: [],
  activeLoadout: 0,
  profile: null,
  talentData: null,
  gen2Data: null,
  shops: null,
  extraSkillDefs: [],
  characterId: '',
  talentRows: [],
};

const detail = $('#detail-dialog');
const pickerDialog = $('#picker-dialog');

/* theme */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-btn').innerHTML = theme === 'dark'
    ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>';
  localStorage.setItem(THEME_KEY, theme);
}
applyTheme(localStorage.getItem(THEME_KEY) || 'light');
$('#theme-btn').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

/* image fallback */
document.addEventListener('error', event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.remote) {
    const remote = img.dataset.remote;
    delete img.dataset.remote;
    img.src = remote;
  } else {
    img.classList.add('broken');
  }
}, true);

function normalize(raw) {
  const item = { ...raw };
  for (const key of NUM_KEYS) item[key] = n(raw[key]);
  item.type = raw.type || 'weapon';
  item.title = String(raw.title ?? '');
  item.skills = Array.isArray(raw.skills) ? raw.skills.filter(skill => skill && typeof skill === 'object') : [];
  item.skins = Array.isArray(raw.skins) ? raw.skins : [];
  item.searchText = `${item.title} ${item.id} ${item.baseType || ''} ${item.seriesText || ''} ${item.skills.map(skill => `${skill.title || ''} ${skill.desc || ''} ${skill.maxLvDesc || ''}`).join(' ')}`.toLowerCase();
  return item;
}

async function init() {
  try {
    const [dataRes, versionRes, invRes, profileRes, talentRes, gen2Res, extraRes, shopsRes] = await Promise.all([
      fetch('/data/merged.json'),
      fetch('/data/versions.json').catch(() => null),
      fetch('/data/inventory.json').catch(() => null),
      fetch('/data/profile.json').catch(() => null),
      fetch('/data/talent.json').catch(() => null),
      fetch('/data/gen2.json').catch(() => null),
      fetch('/data/extra-skills.json').catch(() => null),
      fetch('/data/shops.json').catch(() => null),
    ]);
    if (!dataRes.ok) throw new Error('data request failed');
    const raw = await dataRes.json();
    let versions = {};
    if (versionRes && versionRes.ok) {
      try { versions = await versionRes.json(); } catch {}
    }
    state.items = raw.map(normalize);
    for (const item of state.items) {
      state.byUid.set(item.uid, item);
      if (item.id) state.byId.set(item.id, item);
    }
    state.version = versions.merged?.version || '';
    state.liveVersion = versions.original?.version || '';
    $('#version').textContent = state.version ? `v${state.version}` : '';
    if (invRes && invRes.ok) {
      try {
        const inv = await invRes.json();
        state.inventory = Array.isArray(inv) ? inv : [];
        for (const entry of state.inventory) {
          const count = Math.max(1, Math.round(n(entry.count) || 1));
          const title = String(entry.title || '');
          if (!title) continue;
          state.ownedByTitle.set(title, (state.ownedByTitle.get(title) || 0) + count);
        }
      } catch {}
    }
    if (profileRes && profileRes.ok) {
      try { state.profile = await profileRes.json(); } catch {}
    }
    if (talentRes && talentRes.ok) {
      try { state.talentData = await talentRes.json(); } catch {}
    }
    if (gen2Res && gen2Res.ok) {
      try { state.gen2Data = await gen2Res.json(); } catch {}
    }
    if (extraRes && extraRes.ok) {
      try { state.extraSkillDefs = await extraRes.json(); } catch {}
    }
    if (shopsRes && shopsRes.ok) {
      try { state.shops = await shopsRes.json(); } catch {}
    }
    buildShopIndex();
    buildTraits();
    restore();
    buildCharacterSelect();
    buildTypeSeg();
    buildSelects();
    bindEvents();
    renderDex();
    renderLoadoutSelect();
    renderLoadout();
  } catch (err) {
    console.error(err);
    $('#dex-grid').innerHTML = '<div class="empty">数据加载失败：先在终端运行 npm run update</div>';
  }
}

function buildTypeSeg() {
  $('#type-seg').innerHTML = TYPES
    .map(([value, label]) => `<button type="button" data-type="${value}" class="${value === state.dex.type ? 'is-active' : ''}">${label}</button>`)
    .join('');
}

function buildSelects() {
  const rarities = [...new Set(state.items.map(it => it.rarity))].filter(Boolean).sort((a, b) => b - a);
  $('#rarity-select').innerHTML = '<option value="all">全部星级</option>' +
    rarities.map(r => `<option value="${r}">${r}★</option>`).join('');

  const baseTypes = [...new Set(state.items.filter(it => it.type === 'weapon' && it.baseType).map(it => it.baseType))]
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  $('#base-select').innerHTML = '<option value="all">全部武器类型</option>' +
    baseTypes.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');

  const series = new Map();
  for (const item of state.items) {
    if (item.seriesText && item.seriesText !== '无' && !series.has(item.seriesId)) series.set(item.seriesId, item.seriesText);
  }
  const sortedSeries = [...series.entries()].sort((a, b) => a[0] - b[0]);
  $('#series-select').innerHTML = '<option value="all">全部系别</option>' +
    sortedSeries.map(([id, text]) => `<option value="${id}">${esc(text)}</option>`).join('');
}

function dexList() {
  const { q, type, rarity, baseType, series, sort } = state.dex;
  const needle = q.trim().toLowerCase();
  const list = state.items.filter(item => {
    if (type !== 'all' && item.type !== type) return false;
    if (rarity !== 'all' && item.rarity !== Number(rarity)) return false;
    if (baseType !== 'all' && item.baseType !== baseType) return false;
    if (series !== 'all' && String(item.seriesId) !== series) return false;
    if (state.dex.owned && !ownedCount(item)) return false;
    if (needle && !item.searchText.includes(needle)) return false;
    return true;
  });
  list.sort((a, b) => {
    if (sort === 'rarity') return b.rarity - a.rarity || b.id - a.id;
    if (sort === 'atk') return (b.damageMaxLv - a.damageMaxLv) || (b.rarity - a.rarity) || b.id - a.id;
    if (sort === 'name') return a.title.localeCompare(b.title, 'zh-Hans-CN');
    return a.id - b.id || a.uid - b.uid;
  });
  return list;
}

function renderDex() {
  const list = dexList();
  const shown = Math.min(state.dex.shown, list.length);
  $('#dex-count').textContent = `${list.length} 件`;
  $('#dex-grid').innerHTML = list.length
    ? list.slice(0, shown).map(item => `
        <button class="equip-card" type="button" data-uid="${item.uid}">
          <div class="equip-icon">${imgTag(item)}${ownedCount(item) ? `<span class="owned-badge">${ownedCount(item) > 1 ? `×${ownedCount(item)}` : '已拥有'}</span>` : ''}</div>
          <div class="equip-name" title="${esc(item.title)}">${esc(item.title)}</div>
          <div class="equip-meta"><span class="rarity">${item.rarity}★</span><span>No.${item.id}</span></div>
        </button>`).join('')
    : '<div class="empty">没有匹配的装备</div>';
}

function openDetail(uid) {
  const item = state.byUid.get(Number(uid));
  if (!item) return;
  detail.innerHTML = renderDetail(item);
  if (!detail.open) detail.showModal();
  requestAnimationFrame(() => {
    const scroll = $('.sheet-scroll', detail);
    if (scroll) scroll.scrollTop = 0;
  });
  showEquipCard(item);
}

function itemChip(entry) {
  if (!entry) return '';
  const target = entry.type === 'equipment' ? state.byId.get(n(entry.id)) : null;
  const content = `${entry.img ? imgTag(entry) : ''}<span>${esc(entry.name || entry.title || '')}</span>`;
  return target
    ? `<button type="button" class="item-chip" data-uid="${target.uid}">${content}</button>`
    : `<span class="item-chip">${content}</span>`;
}

function renderEvolution(item) {
  const formula = item.evolveFormula;
  if (!formula) return '';
  const inputs = Array.isArray(formula.input) ? formula.input : [];
  const outputs = Array.isArray(formula.output) ? formula.output : [];
  if (!inputs.length && !outputs.length) return '';
  const rows = [];
  for (const entry of inputs) {
    const mats = Array.isArray(entry.materials) && entry.materials.length
      ? `<div class="mats">${entry.materials.map(mat => `<span class="mat">${esc(mat.name)} ×${n(mat.num)}</span>`).join('')}</div>` : '';
    rows.push(`<div class="formula-row">${itemChip(entry.input)}<span class="arrow">→</span>${itemChip(entry.output)}${mats}</div>`);
  }
  for (const entry of outputs) {
    rows.push(`<div class="formula-row">${itemChip(entry.input)}<span class="arrow">→</span>${itemChip(entry.output)}</div>`);
  }
  return `<div class="section"><div class="section-title">进化</div><div class="formula-list">${rows.join('')}</div></div>`;
}

function renderAwaken(item) {
  const awaken = Array.isArray(item.awakenFormula) ? item.awakenFormula : [];
  if (!awaken.length) return '';
  const chips = awaken.map(entry => {
    let target = null;
    let name = '';
    if (entry && typeof entry === 'object') {
      target = entry.type === 'equipment' ? state.byId.get(n(entry.id)) : null;
      name = entry.name || entry.title || '';
    } else {
      target = state.byUid.get(n(entry)) || state.byId.get(n(entry));
      name = target ? target.title : `#${entry}`;
    }
    const content = target
      ? `${imgTag(target)}<span>${esc(target.title)}</span>`
      : `<span>${esc(name)}</span>`;
    return target
      ? `<button type="button" class="item-chip" data-uid="${target.uid}">${content}</button>`
      : `<span class="item-chip">${content}</span>`;
  });
  return `<div class="section"><div class="section-title">觉醒材料</div><div class="formula-list"><div class="formula-row">${chips.join('')}</div></div></div>`;
}

function renderSkins(item) {
  if (!item.skins.length) return '';
  return `<div class="section"><div class="section-title">皮肤</div><div class="formula-list">
    ${item.skins.map(skin => `<div class="formula-row"><span class="item-chip"><span>${esc(skin.name || '')}</span></span></div>`).join('')}
  </div></div>`;
}

function renderDetail(item) {
  const file = `${safeName(item.title)}-图鉴卡.png`;
  const owned = ownedCount(item);
  const more = [renderEvolution(item), renderAwaken(item), renderSkins(item)].join('').trim();
  return `
    <button class="icon-btn sheet-close" type="button" data-close aria-label="关闭">
      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
    </button>
    <div class="sheet-scroll card-sheet">
      <div class="card-sheet-head">
        <div class="card-sheet-title"><b>${esc(item.title)}</b><span>${owned ? `已拥有 ×${owned}` : '未拥有'}</span></div>
        <div class="card-actions">
          <button type="button" class="ghost-btn" data-card-copy disabled><span>复制</span></button>
          <a class="ghost-btn primary" data-card-dl download="${esc(file)}" aria-disabled="true">下载 PNG</a>
        </div>
      </div>
      <div class="card-preview"><div class="empty">正在生成图鉴卡…</div></div>
      ${guideDetailSection(item)}
      ${more ? `<details class="more-info"><summary>更多资料（进化 / 觉醒 / 皮肤）</summary>${more}</details>` : ''}
    </div>`;
}

/* loadout */
function slotParts(slot) {
  const [kind, index = '0'] = String(slot).split(':');
  return [kind, Number(index) || 0];
}
function getSlotUid(kind, index) {
  if (kind === 'weapon') return state.loadout.weapons[index];
  if (kind === 'passiveSkill') return state.loadout.badges[index];
  if (kind === 'backupWeapon') return state.loadout.backup.weapons[index];
  if (kind === 'backupBadge') return state.loadout.backup.badges[index];
  if (kind === 'backupCostume') return state.loadout.backup.costume;
  if (kind === 'backupPet') return state.loadout.backup.pet;
  return state.loadout[kind];
}
function setSlotUid(kind, index, uid) {
  if (kind === 'weapon') state.loadout.weapons[index] = uid;
  else if (kind === 'passiveSkill') state.loadout.badges[index] = uid;
  else if (kind === 'backupWeapon') state.loadout.backup.weapons[index] = uid;
  else if (kind === 'backupBadge') state.loadout.backup.badges[index] = uid;
  else if (kind === 'backupCostume') state.loadout.backup.costume = uid;
  else if (kind === 'backupPet') state.loadout.backup.pet = uid;
  else state.loadout[kind] = uid;
}
function getSlotItem(kind, index) {
  const uid = getSlotUid(kind, index);
  return uid ? state.byUid.get(uid) || null : null;
}
function levelOf(item) {
  const stored = state.loadout.levels[item.uid];
  const cap = Math.max(1, item.maxlv || 1);
  return clamp(Math.round(n(stored) || cap), 1, cap);
}
function multOf(item) {
  const stored = state.loadout.mults[item.uid];
  return stored === undefined ? 100 : Math.max(0, n(stored));
}
function ownedCount(item) {
  return state.ownedByTitle.get(item.title) || 0;
}
function loadoutUses(title, exceptSlot = '') {
  const slots = [];
  for (const kind of ['weapon', 'backupWeapon', 'passiveSkill', 'backupBadge']) {
    for (let i = 0; i < 3; i++) slots.push([kind, i]);
  }
  for (const kind of ['costume', 'backupCostume', 'pet', 'backupPet']) slots.push([kind, 0]);
  let count = 0;
  for (const [kind, index] of slots) {
    if (`${kind}:${index}` === exceptSlot) continue;
    const item = getSlotItem(kind, index);
    if (item && item.title === title) count++;
  }
  return count;
}
function availableCount(item, slot) {
  return Math.max(0, ownedCount(item) - loadoutUses(item.title, slot));
}

function buildTraits() {
  const map = new Map();
  for (const item of state.items) {
    if (item.type !== 'pet') continue;
    for (const list of [item.characters, item.mega]) {
      for (const entry of (Array.isArray(list) ? list : [])) {
        if (!entry || entry.baseType !== 'character' || !entry.name) continue;
        const props = entry.skill && Array.isArray(entry.skill.props) ? entry.skill.props : null;
        if (!props || map.has(entry.name)) continue;
        map.set(entry.name, { name: entry.name, desc: entry.skill.desc || '', props });
      }
    }
  }
  state.traitDefs = [...map.values()];
  state.traits = {};
  for (const [name, layer] of Object.entries(DEFAULT_TRAITS)) {
    if (map.has(name)) state.traits[name] = layer;
  }
}

function traitCategory(name) {
  for (const [pattern, cat] of TRAIT_CATS) {
    if (pattern.test(name)) return cat;
  }
  return null;
}

const TALENT_PATTERNS = [
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?全伤害/, cat: 'all', label: '全伤' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?物理伤害/, cat: 'physic', label: '物理伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?元素伤害/, cat: 'element', label: '元素伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?火焰伤害/, cat: 'fire', label: '火焰伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?冰霜伤害/, cat: 'snow', label: '冰霜伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?雷电伤害/, cat: 'power', label: '雷电伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?毒伤害/, cat: 'poison', label: '毒伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?暴击率/, cat: 'critRate', label: '暴击率' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?暴击伤害/, cat: 'critDmg', label: '暴击伤害' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?攻速/, cat: 'speed', label: '攻速' },
  { re: /增加(\d+(?:\.\d+)?)%[^，。；]*?弹药量/, cat: 'ammo', label: '载弹' },
  { re: /(?:提升|增加|提高)(\d+(?:\.\d+)?)%[^，。；]*?武器攻击力/, cat: 'atk', label: '武器攻击' },
];
const TALENT_COND_RE = /时|后|持续|最多|每|切换|装备|手持|仅|命中|击中|触发|叠加|层|手枪|步枪|霰弹|火箭|投掷|放置|喷雾|近战|电锯|狙击|特殊|单兵|自动|速射|额外|失效|概率|冷却|敌人|半径|距离/;

function gen1Character() {
  return (state.profile?.characters?.gen1 || []).find(c => c.id === state.characterId) || null;
}
function gen2Character() {
  return (state.gen2Data?.characters || []).find(c => c.id === state.characterId) || null;
}
function weaponFamily(item) {
  const type = String(item.baseType || '');
  if (type.startsWith('近战')) return 'melee';
  if (type.startsWith('喷雾')) return 'spray';
  if (type === '单兵火箭') return 'rocket';
  if (type === '放置-炮台') return 'turret';
  return 'other';
}
function equippedStarSpirit() {
  for (let i = 0; i < 3; i++) {
    const item = getSlotItem('passiveSkill', i);
    if (item && item.title.includes('空想星灵')) return item;
  }
  return null;
}
function starSpiritSystem() {
  const star = equippedStarSpirit();
  if (!star) return null;
  if (/狮子|双鱼|射手/.test(star.title)) return 'crit';
  if (/处女|金牛|白羊/.test(star.title)) return 'attack';
  if (/双子|天秤|巨蟹/.test(star.title)) return 'speed';
  if (/水瓶|天蝎|摩羯/.test(star.title)) return 'ammo';
  return null;
}
function xiluAutoBuff() {
  if (!selectedItems().some(item => item.title === '希露的小小心愿')) return null;
  const system = starSpiritSystem();
  if (system === 'crit') return { label: '希露·暴击', critRate: 250, critDmg: 300 };
  if (system === 'attack') return { label: '希露·攻击', atk: 600 };
  if (system === 'speed') return { label: '希露·攻速', speed: 350 };
  if (system === 'ammo') return { label: '希露·全伤', all: 1000, ammo: 20 };
  return null;
}
function availableExtraSkills(type) {
  const seen = new Set();
  const list = [];
  for (const def of state.extraSkillDefs) {
    if (def.type !== type) continue;
    if (!state.ownedByTitle.has(def.sourceTitle)) continue;
    if (seen.has(def.title)) continue;
    seen.add(def.title);
    list.push(def);
  }
  return list;
}
function grantedBuffs(item) {
  const out = { all: 0, atk: 0, critRate: 0, critDmg: 0, speed: 0, ammo: 0 };
  if (!state.loadout.granted) return out;
  const titles = [state.loadout.granted.active, ...state.loadout.granted.passives].filter(Boolean);
  for (const title of titles) {
    const def = state.extraSkillDefs.find(entry => entry.title === title);
    if (!def) continue;
    const text = def.maxLvDesc || def.desc || '';
    if (text.includes('空想神话系列武器') && item.seriesText !== '空想神话') continue;
    const grab = re => {
      const match = text.match(re);
      return match ? n(match[1]) : 0;
    };
    out.all += grab(/(?:提升|增加)(\d+(?:\.\d+)?)%[^，。；]*?造成的伤害/);
    out.critRate += grab(/(?:提升|增加)(\d+(?:\.\d+)?)%[^，。；]*?暴击率/);
    out.critDmg += grab(/(?:提升|增加)(\d+(?:\.\d+)?)%[^，。；]*?暴击伤害/);
    out.atk += grab(/(?:提升|增加)(\d+(?:\.\d+)?)%[^，。；]*?攻击力/);
    out.speed += grab(/(?:提升|增加)(\d+(?:\.\d+)?)%[^，。；]*?攻速/);
    out.ammo += grab(/增加(\d+(?:\.\d+)?)%[^，。；]*?载弹量/);
  }
  return out;
}
function renderGranted() {
  if (!$('#grant-btn-active')) return;
  if (!state.loadout.granted) state.loadout.granted = { active: null, passives: [null, null, null] };
  const actives = availableExtraSkills('主动');
  const passives = availableExtraSkills('被动');
  if (state.loadout.granted.active && !actives.some(def => def.title === state.loadout.granted.active)) state.loadout.granted.active = null;
  for (let i = 0; i < 3; i++) {
    if (state.loadout.granted.passives[i] && !passives.some(def => def.title === state.loadout.granted.passives[i])) state.loadout.granted.passives[i] = null;
  }
  updateGrantSlot('active', state.loadout.granted.active);
  for (let i = 0; i < 3; i++) updateGrantSlot(i, state.loadout.granted.passives[i]);
}
function updateGrantSlot(slot, title) {
  const icon = $(`#grant-icon-${slot}`);
  const desc = $(`#grant-desc-${slot}`);
  const button = $(`#grant-btn-${slot}`);
  if (!icon || !desc || !button) return;
  const label = slot === 'active' ? '主动' : `被动 ${Number(slot) + 1}`;
  const def = state.extraSkillDefs.find(entry => entry.title === title);
  if (!def) {
    icon.innerHTML = '';
    desc.textContent = '';
    button.textContent = `${label} · 未选择`;
    return;
  }
  const source = state.byUid.get(def.sourceUid);
  icon.innerHTML = source ? imgTag(source) : '';
  desc.textContent = def.maxLvDesc || def.desc || '';
  button.textContent = `${def.title} · ${def.sourceTitle}`;
}
function openGrantPicker(type, index) {
  state.grantPicker = { type, index };
  $('#grant-dialog-title').textContent = type === '主动' ? '选择主动赋予技能' : '选择被动赋予技能';
  renderGrantList();
  const dialog = $('#grant-dialog');
  if (!dialog.open) dialog.showModal();
}
function renderGrantList() {
  const { type, index } = state.grantPicker;
  const list = availableExtraSkills(type);
  const current = index === 'active' ? state.loadout.granted.active : state.loadout.granted.passives[index];
  $('#grant-list').innerHTML = '<button class="grant-option" type="button" data-grant-title=""><span class="grant-option-none">无</span></button>' +
    list.map(def => {
      const source = state.byUid.get(def.sourceUid);
      return `<button class="grant-option${def.title === current ? ' is-current' : ''}" type="button" data-grant-title="${esc(def.title)}">
        <span class="grant-option-icon">${source ? imgTag(source) : ''}</span>
        <span class="grant-option-main"><b>${esc(def.title)}</b><em>${esc(def.sourceTitle)}</em><small>${esc(def.maxLvDesc || def.desc || '')}</small></span>
      </button>`;
    }).join('');
}
function selectGrant(title) {
  const { index } = state.grantPicker;
  if (index === 'active') state.loadout.granted.active = title || null;
  else state.loadout.granted.passives[index] = title || null;
  updateGrantSlot(index, title || null);
  $('#grant-dialog').close();
  updateLoadoutMeta();
  renderCandidates();
  renderResults();
  save();
}
function setAutoBuffs(item) {
  const family = weaponFamily(item);
  const type = String(item.baseType || '');
  const has = title => selectedItems().some(x => x.title === title);
  const out = {
    atk: 0, all: 0, critRate: 0, critDmg: 0, speed: 0, ammo: 0, vulnerable: 0, flatAtk: 0,
    critRateMult: 1, critDmgMult: 1, extraMult: 1, haibin: false, labels: [],
  };
  const star = equippedStarSpirit();
  if (item.title === '疾恶波动') {
    out.critRate += 690;
    out.all += 780;
    out.vulnerable += 80;
    out.extraMult *= 2.2;
    out.labels.push('焚恶6层');
  }
  if (has('海滨霸主') && /^(近战|手枪|自动步枪|霰弹)/.test(type)) {
    out.haibin = true;
    out.labels.push('海滨');
  }
  if (has('茶茶') && family === 'melee') {
    out.atk += 120;
    out.critDmg += 200;
  }
  if (star && star.title.includes('狮子') && family === 'melee') {
    out.all += 400;
    if (item.title === '疾恶波动') {
      out.critRate += 150;
      out.all += 100;
    }
    out.labels.push('狮子10层');
  }
  if (has('灾祸之兽') && item.seriesText === '空想神话') {
    out.all += 560;
    out.atk += 178.2;
    out.critRate += 178.2;
    out.speed += 178.2;
    out.ammo += 178.2;
    out.labels.push('灾祸');
  }
  const mainCostume = getSlotItem('costume', 0);
  const backupCostume = getSlotItem('backupCostume', 0);
  if (mainCostume && mainCostume.title === '奈亚拉幻形' && backupCostume && backupCostume.title === '爱神的诞生') {
    if (item.damageType === 'physic') out.critRateMult *= 1.15;
    out.critDmg += 65;
    out.labels.push('爱神复制');
  }
  if (has('全知的纹章·闇')) {
    out.critDmgMult *= 2;
    out.flatAtk += 400;
    out.labels.push('纹章');
  }
  return out;
}
function critOverflowInfo(item) {
  const star = equippedStarSpirit();
  if (!star) return null;
  const type = String(item.baseType || '');
  if (star.title.includes('狮子') && type.startsWith('近战')) return { reduction: 0.25 };
  if (star.title.includes('射手') && type.startsWith('自动步枪')) return { reduction: 0.25 };
  return null;
}
function critOverflowMultiplier(critPct, critMult, reduction = 0.25) {
  if (critPct <= 100) return 1 + (critPct / 100) * (critMult - 1);
  let result = critMult;
  let overflow = critPct - 100;
  let tier = 1;
  while (overflow > 0 && tier <= 100) {
    const tierMult = Math.max(2, critMult * (1 - reduction * tier));
    if (overflow >= 100) {
      result *= tierMult;
      overflow -= 100;
    } else {
      result *= 1 + (overflow / 100) * (tierMult - 1);
      overflow = 0;
    }
    tier++;
  }
  return result;
}
function zeroBonus() {
  return { atk: 0, all: 0, element: 0, speed: 0, critRate: 0, ammo: 0 };
}
function gen2BaseTotals(c, level) {
  if (!c._totalsCache) c._totalsCache = {};
  if (c._totalsCache[level]) return c._totalsCache[level];
  const out = { generic: zeroBonus(), melee: zeroBonus(), spray: zeroBonus(), rocket: zeroBonus(), turret: zeroBonus() };
  for (const entry of c.baseLevels?.entries || []) {
    if (n(entry.lv) > level) continue;
    const text = entry.text || '';
    let family = 'generic';
    if (text.includes('近战类武器')) family = 'melee';
    else if (text.includes('喷雾类武器')) family = 'spray';
    else if (text.includes('单兵火箭类武器')) family = 'rocket';
    else if (text.includes('放置-炮台类武器')) family = 'turret';
    const bucket = out[family];
    const grab = re => {
      const match = text.match(re);
      return match ? n(match[1]) : 0;
    };
    bucket.atk += grab(/攻击力提升(\d+(?:\.\d+)?)%/);
    bucket.all += grab(/全伤害提升(\d+(?:\.\d+)?)%/);
    bucket.element += grab(/全属性伤害增加(\d+(?:\.\d+)?)%/);
    bucket.speed += grab(/攻速提升(\d+(?:\.\d+)?)%/);
    bucket.critRate += grab(/暴击率增加(\d+(?:\.\d+)?)%/) || grab(/暴击率\s*\+(\d+(?:\.\d+)?)%/);
    bucket.ammo += grab(/载弹量增加(\d+(?:\.\d+)?)%/);
  }
  c._totalsCache[level] = out;
  return out;
}
function gen2WeaponTotals(item) {
  const c = gen2Character();
  if (!c) return zeroBonus();
  const max = n(c.baseLevels?.maxLevel) || 50;
  const level = clamp(n(c.currentLevel) || max, 1, max);
  const totals = gen2BaseTotals(c, level);
  const base = totals.generic;
  const family = totals[weaponFamily(item)] || zeroBonus();
  const out = zeroBonus();
  for (const key of Object.keys(out)) out[key] = n(base[key]) + n(family[key]);
  return out;
}
function buildCharacterSelect() {
  const select = $('#character-select');
  if (!select) return;
  const gen1 = state.profile?.characters?.gen1 || [];
  const gen2 = state.gen2Data?.characters || [];
  select.innerHTML = '<option value="">二代角色（通用加成）</option>' +
    gen1.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') +
    gen2.map(c => `<option value="${esc(c.id)}">${esc(c.name)}（二代）</option>`).join('');
  select.value = state.characterId || '';
}

function talentRowsFor(characterId) {
  const nodes = state.talentData?.talents?.[characterId] || [];
  const rows = [];
  for (const node of nodes) {
    const text = node.maxLvDesc || node.desc || '';
    for (const { re, cat, label } of TALENT_PATTERNS) {
      const match = text.match(re);
      if (!match) continue;
      const value = Number(match[1]);
      if (!Number.isFinite(value) || value <= 0) continue;
      const conditional = TALENT_COND_RE.test(text);
      rows.push({
        key: `${node.uid}:${cat}:${rows.length}`,
        node: node.title,
        label,
        cat,
        value,
        unit: '%',
        conditional,
        enabled: !conditional,
        raw: text,
      });
    }
  }
  return rows;
}

function applyTalentRows(characterId, savedRows) {
  if (!characterId) {
    state.talentRows = [];
    return;
  }
  const rows = talentRowsFor(characterId);
  const saved = new Map((Array.isArray(savedRows) ? savedRows : []).map(row => [row.key, row]));
  for (const row of rows) {
    const entry = saved.get(row.key);
    if (entry) {
      row.enabled = Boolean(entry.enabled);
      row.value = n(entry.value);
    }
  }
  state.talentRows = rows;
}

function updateCharacterCard() {
  const gen1 = gen1Character();
  const gen2 = gen2Character();
  const selected = gen1 || gen2;
  $('#character-name').textContent = selected ? selected.name : '二代角色';
  $('#character-meta').textContent = gen1 ? '一代 · 圣痕' : gen2 ? '二代 · 链接' : '主动 1 / 被动 3';
  $('#character-gen').textContent = gen1 ? '一代' : '二代';
  $('#character-art').textContent = selected ? selected.name.slice(0, 1) : '二';
  const group = $('#gen2-skill-group');
  if (group) group.hidden = Boolean(gen1);
  const select = $('#character-select');
  if (select) select.value = state.characterId || '';
}

function renderTalents() {
  const box = $('#talent-box');
  if (!box) return;
  if (!gen1Character()) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const enabled = state.talentRows.filter(row => row.enabled).length;
  $('#talent-count').textContent = `${enabled}/${state.talentRows.length}`;
  $('#talent-list').innerHTML = state.talentRows.length ? state.talentRows.map((row, index) => `
    <label class="source-row talent-row" title="${esc(row.raw)}">
      <input type="checkbox" data-talent-index="${index}" ${row.enabled ? 'checked' : ''}>
      <span class="source-name">${esc(row.node)} · ${esc(row.label)}${row.conditional ? ' <em class="tag-cond">条件</em>' : ''}</span>
      <input type="number" step="0.1" data-talent-value="${index}" value="${row.value}">
      <span class="source-unit">${row.unit}</span>
    </label>`).join('') : '<div class="empty">没有可解析的圣痕加成</div>';
}

const GEN2_FAMILY_LABELS = { generic: '通用', melee: '近战', spray: '喷雾', rocket: '火箭', turret: '炮台' };
const GEN2_STAT_LABELS = { atk: '攻击', all: '全伤', element: '全属性', speed: '攻速', critRate: '暴击率', ammo: '载弹' };

function renderGen2Box() {
  const box = $('#gen2-box');
  if (!box) return;
  const c = gen2Character();
  if (!c) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const max = n(c.baseLevels?.maxLevel) || 50;
  const level = clamp(n(c.currentLevel) || max, 1, max);
  const totals = gen2BaseTotals(c, level);
  const rows = [];
  for (const family of ['melee', 'spray', 'rocket', 'turret', 'generic']) {
    const bucket = totals[family] || {};
    for (const stat of ['atk', 'all', 'element', 'speed', 'critRate', 'ammo']) {
      const value = n(bucket[stat]);
      if (!value) continue;
      rows.push(`<div class="gen2-row"><span>${GEN2_FAMILY_LABELS[family]}${GEN2_STAT_LABELS[stat]}</span><b>+${value}%</b></div>`);
    }
  }
  const active = c.active ? `<div class="gen2-row"><span>终结技</span><b>${esc(c.active.name)}</b></div>` : '';
  const mastery = (c.masterySkills || []).map(s => `${s.name}·${s.equipped}`).join('、');
  const limits = (c.limitBreak?.nodes || []).filter(n => n.activated).map(n => `限解${n.degree}·${n.name}`).join('、');
  $('#gen2-count').textContent = `Lv ${level}/${max}`;
  $('#gen2-list').innerHTML = rows.join('') + active +
    (mastery ? `<div class="gen2-row gen2-wide"><span>精通</span><b>${esc(mastery)}</b></div>` : '') +
    (limits ? `<div class="gen2-row gen2-wide"><span>限解</span><b>${esc(limits)}</b></div>` : '') +
    '<div class="gen2-note">基础加成已按武器类型计入伤害；终结技 / 精通 / 限解未计入。</div>';
}

function bonusTotals() {
  const keys = ['all', 'physic', 'element', 'fire', 'snow', 'power', 'light', 'poison', 'weaponType', 'dealt', 'vulnerable', 'desperate', 'critDmg', 'critRate', 'speed', 'reduce', 'atk', 'flatAtk', 'ammo'];
  const totals = Object.fromEntries(keys.map(key => [key, 0]));
  for (const buff of BUFFS) totals[buff.key] = n(state.buffs[buff.key]);
  for (const def of state.traitDefs) {
    const layer = clamp(Math.round(n(state.traits[def.name])), 0, def.props.length);
    if (!layer) continue;
    const cat = traitCategory(def.name);
    if (!cat) continue;
    totals[cat] += n(def.props[layer - 1]) * 100;
  }
  if (!state.characterId) {
    for (const skill of state.characterSkills) {
      if (!skill.enabled || !Object.hasOwn(totals, skill.cat)) continue;
      totals[skill.cat] += n(skill.value) * clamp(n(skill.uptime), 0, 100) / 100;
    }
  }
  for (const row of state.talentRows) {
    if (!row.enabled || !Object.hasOwn(totals, row.cat)) continue;
    totals[row.cat] += n(row.value);
  }
  return totals;
}

function filledSlot(kind, index, item, label) {
  const lv = levelOf(item);
  const slot = `${kind}:${index}`;
  const locked = Boolean(state.loadout.locks?.[slot]);
  let sub = TYPE_LABEL[item.type] || label;
  if (item.type === 'weapon') {
    sub = `攻击 ${fmtInt(itemStat(item, 'damage', lv))}`;
  } else if (item.type === 'costume') {
    sub = `HP ${fmtInt(itemStat(item, 'hp', lv))}`;
  }
  return `<div class="slot">
    <div class="slot-top">
      <div class="slot-icon">${imgTag(item)}</div>
      <div class="slot-title">
        <button class="slot-name" type="button" data-detail="${item.uid}" title="${esc(item.title)}">${esc(item.title)}</button>
        <div class="slot-sub">${esc(sub)}</div>
      </div>
    </div>
    <button class="slot-remove" type="button" data-remove="${slot}" aria-label="移除">×</button>
    <button class="slot-lock${locked ? ' is-locked' : ''}" type="button" data-lock="${slot}" aria-pressed="${locked}" aria-label="${locked ? '解锁' : '锁定'}" title="${locked ? '优化器不会换这件（手动仍可换）' : '锁定后优化器不会换这件'}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="${locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7-2.6'}"></path></svg>
    </button>
    <div class="slot-controls">
      <label class="field">Lv <input type="number" min="1" max="${item.maxlv || 1}" value="${lv}" data-level="${kind}:${index}"></label>
      ${item.type === 'weapon'
        ? `<label class="field">技能 <input type="number" min="0" step="1" value="${multOf(item)}" data-mult="${kind}:${index}">%</label>`
        : ''}
      <button class="slot-pick" type="button" data-pick="${kind}:${index}">更换</button>
      <span class="slot-stat">No.${item.id}</span>
    </div>
  </div>`;
}

function emptySlot(kind, index, label) {
  return `<button class="slot slot-empty" type="button" data-slot="${kind}:${index}"><span>+ ${label}</span></button>`;
}

function renderSlots() {
  const top = [
    ['costume', 0, '服装'], ['weapon', 0, '武器 1'], ['weapon', 1, '武器 2'], ['weapon', 2, '武器 3'],
  ];
  const bottom = [
    ['pet', 0, '使魔'], ['passiveSkill', 0, '徽章 1'], ['passiveSkill', 1, '徽章 2'], ['passiveSkill', 2, '徽章 3'],
  ];
  const render = rows => rows.map(([kind, index, label]) => {
    const item = getSlotItem(kind, index);
    return item ? filledSlot(kind, index, item, label) : emptySlot(kind, index, label);
  }).join('');
  $('#top-slots').innerHTML = render(top);
  $('#bottom-slots').innerHTML = render(bottom);
  const backupTop = [
    ['backupCostume', 0, '备用服装'], ['backupWeapon', 0, '备用武器 1'], ['backupWeapon', 1, '备用武器 2'], ['backupWeapon', 2, '备用武器 3'],
  ];
  const backupBottom = [
    ['backupPet', 0, '备用使魔'], ['backupBadge', 0, '备用徽章 1'], ['backupBadge', 1, '备用徽章 2'], ['backupBadge', 2, '备用徽章 3'],
  ];
  $('#backup-top').innerHTML = render(backupTop);
  $('#backup-bottom').innerHTML = render(backupBottom);
}

function renderBuffs() {
  $('#buff-grid').innerHTML = BUFFS.map(buff => `
    <label class="buff"><span>${buff.label}</span>
      <input type="number" step="0.1" inputmode="decimal" value="${state.buffs[buff.key]}" data-buff="${buff.key}">
    </label>`).join('');
}

function renderCharacterSkills() {
  $('#character-skills').innerHTML = state.characterSkills.map((skill, index) => `
    <label class="source-row">
      <input type="checkbox" data-char-skill="${index}" ${skill.enabled ? 'checked' : ''}>
      <span class="source-name">${esc(skill.label)}</span>
      <input type="number" step="0.1" data-char-value="${index}" value="${skill.value}">
      <span class="source-unit">${skill.unit || '%'}</span>
      <span class="source-uptime">覆盖 <input type="number" min="0" max="100" data-char-uptime="${index}" value="${skill.uptime}">%</span>
    </label>`).join('');
  const enabled = state.characterSkills.filter(skill => skill.enabled).length;
  $('#char-skill-count').textContent = `${enabled}/${state.characterSkills.length}`;
}

function renderTraits() {
  $('#trait-panel').innerHTML = state.traitDefs.map(def => {
    const layer = clamp(Math.round(n(state.traits[def.name])), 0, def.props.length);
    const cat = traitCategory(def.name);
    const value = layer && cat ? fmtPct(n(def.props[layer - 1]) * 100) : (layer ? '不计伤害' : '');
    return `<label class="trait-row">
      <span class="trait-name">${esc(def.name)}</span>
      <input type="number" min="0" max="${def.props.length}" data-trait="${esc(def.name)}" value="${layer}">
      <span class="trait-value">${value}</span>
    </label>`;
  }).join('');
  const layers = Object.values(state.traits).reduce((sum, value) => sum + n(value), 0);
  $('#trait-total').textContent = `${layers} 层`;
}

function updateLoadoutMeta() {
  const items = selectedItems();
  const cost = items.reduce((sum, item) => sum + n(item.cost), 0);
  const limit = Math.max(1, n(state.weightLimit) || 288);
  const weight = $('#weight-total');
  weight.textContent = fmtInt(cost);
  weight.classList.toggle('over', cost > limit);
  $('#weight-limit').value = document.activeElement === $('#weight-limit') ? $('#weight-limit').value : limit;
  $('#loadout-name').value = document.activeElement === $('#loadout-name') ? $('#loadout-name').value : (state.loadoutName || '配装 1');
  const enabled = state.characterId ? 0 : state.characterSkills.filter(skill => skill.enabled).length;
  $('#skill-count').textContent = enabled;
  const totals = bonusTotals();
  const parts = [];
  if (totals.all) parts.push(`全伤 +${fmtPct(totals.all)}`);
  if (totals.atk) parts.push(`武器攻击 +${fmtPct(totals.atk)}`);
  if (totals.flatAtk) parts.push(`固定攻击 +${fmtInt(totals.flatAtk)}`);
  if (totals.speed) parts.push(`攻速 +${fmtPct(totals.speed)}`);
  if (totals.critRate) parts.push(`暴击率 +${fmtPct(totals.critRate)}`);
  if (totals.critDmg) parts.push(`暴伤 +${fmtPct(totals.critDmg)}`);
  $('#character-summary').innerHTML = parts.length
    ? parts.map(part => `<span>${esc(part)}</span>`).join('')
    : '<span>未启用角色加成</span>';
}

function selectedItems() {
  const result = [];
  for (const kind of ['weapon', 'passiveSkill']) {
    for (let i = 0; i < 3; i++) {
      const item = getSlotItem(kind, i);
      if (item) result.push(item);
    }
  }
  for (const kind of ['costume', 'pet']) {
    const item = getSlotItem(kind, 0);
    if (item) result.push(item);
  }
  return result;
}

function calcWeapon(item) {
  const lv = levelOf(item);
  const t = { ...bonusTotals() };
  const g = gen2WeaponTotals(item);
  for (const key of ['atk', 'all', 'element', 'speed', 'critRate', 'ammo']) {
    t[key] = n(t[key]) + n(g[key]);
  }
  const xilu = xiluAutoBuff();
  if (xilu) {
    for (const key of ['atk', 'all', 'speed', 'critRate', 'critDmg', 'ammo']) {
      t[key] = n(t[key]) + n(xilu[key]);
    }
  }
  const set = setAutoBuffs(item);
  for (const key of ['atk', 'all', 'critRate', 'critDmg', 'speed', 'ammo', 'vulnerable', 'flatAtk']) {
    t[key] = n(t[key]) + n(set[key]);
  }
  const grant = grantedBuffs(item);
  for (const key of ['atk', 'all', 'critRate', 'critDmg', 'speed', 'ammo']) {
    t[key] = n(t[key]) + n(grant[key]);
  }
  const panel = (itemStat(item, 'damage', lv) + n(t.flatAtk)) * (1 + n(t.atk) / 100);
  const skill = multOf(item) / 100;
  const elementCat = { fire: 'fire', snow: 'snow', power: 'power', light: 'light', poison: 'poison' }[item.damageType];
  const typeMult = item.damageType === 'physic'
    ? 1 + n(t.physic) / 100
    : elementCat ? 1 + (n(t.element) + n(t[elementCat])) / 100 : 1;
  const baseMult = (1 + n(t.all) / 100)
    * (1 + n(t.weaponType) / 100)
    * (1 + n(t.dealt) / 100)
    * (1 + n(t.vulnerable) / 100)
    * (1 + n(t.desperate) / 100);
  const reduction = 1 - clamp(n(t.reduce), 0, 100) / 100;
  const critRatePct = (item.criticalRate * 100 + n(t.critRate)) * (set.critRateMult || 1);
  let extraMult = set.extraMult || 1;
  if (set.haibin && critRatePct >= 200) {
    extraMult *= Math.pow(3, Math.min(5, Math.floor(critRatePct / 200)));
  }
  const noncrit = panel * skill * baseMult * typeMult * reduction * extraMult;
  const critMult = (2 + n(t.critDmg) / 100) * (set.critDmgMult || 1);
  const overflowInfo = critOverflowInfo(item);
  const critRate = clamp(critRatePct / 100, 0, 1);
  let overflowMult = 1;
  let crit;
  let expected;
  if (overflowInfo) {
    overflowMult = critOverflowMultiplier(critRatePct, critMult, overflowInfo.reduction);
    crit = noncrit * overflowMult;
    expected = crit;
  } else {
    crit = noncrit * critMult;
    expected = noncrit * (1 + critRate * (critMult - 1));
  }
  const speed = itemStat(item, 'fireRate', lv);
  const pellets = Math.max(1, Math.round(item.multiShootLineNum) || 1);
  const dps = speed > 0 ? expected * speed * pellets * (1 + n(t.speed) / 100) : 0;
  return { lv, panel, skill, noncrit, crit, expected, dps, critMult, critRate, critRatePct, overflowInfo, overflowMult, speed, pellets, elementCat, t, xilu, set, extraMult };
}

function resultCard(item) {
  const c = calcWeapon(item);
  const t = c.t;
  const typeName = item.damageType === 'physic' ? '物理' : ELEMENTAL.has(item.damageType) ? '元素' : '属性';
  const typeValue = item.damageType === 'physic'
    ? factor(t.physic)
    : c.elementCat ? `×${(1 + (n(t.element) + n(t[c.elementCat])) / 100).toFixed(2)}` : '×1.00';
  const line1 = `面板 ${fmtInt(c.panel)} × 倍率 ${fmtPct(c.skill * 100, 1)} × 全伤 ${factor(t.all)} × ${typeName} ${typeValue} × 类型 ${factor(t.weaponType)} × 造伤 ${factor(t.dealt)} × 易伤 ${factor(t.vulnerable)} × 濒死 ${factor(t.desperate)}${c.extraMult !== 1 ? ` × 套装 ${factor((c.extraMult - 1) * 100)}` : ''}`;
  const critLabel = c.overflowInfo
    ? `暴击溢出 ×${fmtDmg(c.overflowMult)}（暴击率 ${fmtPct(c.critRatePct, 1)}）`
    : `暴击 ×${fmtDec(c.critMult, 2)}（率 ${fmtPct(c.critRate * 100, 1)}）`;
  const line2 = `敌人减伤 ${fmtPct(clamp(n(t.reduce), 0, 100), 1)} → 单发 ${fmtDmg(c.noncrit)} · ${critLabel} → ${fmtDmg(c.crit)}`;
  const line3 = `期望单发 ${fmtDmg(c.expected)} × 攻速 ${fmtDec(c.speed, 2)} × 弹片 ${c.pellets} × 攻速加成 ${factor(t.speed)} = ${c.speed > 0 ? fmtDmg(c.dps) : '—'}`;
  return `<article class="result">
    <div class="result-head">
      ${imgTag(item)}
      <div><b>${esc(item.title)}</b><span>面板 ${fmtInt(c.panel)} · 攻速 ${fmtDec(c.speed, 2)}${c.pellets > 1 ? ` · ${c.pellets} 弹片` : ''} · Lv.${c.lv}${c.xilu ? ` · ${esc(c.xilu.label)}` : ''}</span></div>
    </div>
    <div class="result-grid">
      <div><span>单发</span><b>${fmtDmg(c.noncrit)}</b></div>
      <div><span>暴击</span><b>${fmtDmg(c.crit)}</b></div>
      <div><span>DPS</span><b>${c.speed > 0 ? fmtDmg(c.dps) : '—'}</b></div>
    </div>
    <details><summary>明细</summary>
      <p class="factor-line">${line1}</p>
      <p class="factor-line">${line2}</p>
      <p class="factor-line">${line3}</p>
    </details>
  </article>`;
}

function renderResults() {
  const openStates = $$('#result-list details').map(details => details.open);
  const weapons = state.loadout.weapons
    .map(uid => (uid ? state.byUid.get(uid) : null))
    .filter(Boolean);
  const calibrated = calibratedResultCard();
  $('#result-list').innerHTML = calibrated || (weapons.length
    ? weapons.map(resultCard).join('')
    : '<div class="empty">先选武器</div>');
  $$('#result-list details').forEach((details, index) => {
    if (openStates[index]) details.open = true;
  });
  renderSkillRef();
}

function calibratedResultCard() {
  const currentWeapons = state.loadout.weapons.map(engineItem).filter(Boolean);
  if (!currentWeapons.some(item => item.title === '雷鸣萨迦')) return '';
  const core = optimizeCore();
  if (!core.saka) return '';
  const build = optimizeBuild([core.saka, ...core.supports].slice(0, 3), core.badges, core, A03_BREAKS);
  const stable = calcWithBuffs(build, stableFlags());
  const burst = calcWithBuffs(build, burstFlags(build));
  if (!stable.supported) return '';
  const rows = [
    ['伤害提升', `${fmtDmg(stable.damage.panel)}%`, `${fmtDmg(burst.damage.panel)}%`],
    ['武器攻击', fmtInt(stable.attack.total), fmtInt(burst.attack.total)],
    ['屏幕载弹', fmtInt(stable.ammo.screen), fmtInt(burst.ammo.screen)],
    ['暴击 / 暴伤', `${fmtDec(stable.crit.rate, 0)}% / ${fmtDec(stable.crit.dmgPanel, 0)}%`, `${fmtDec(burst.crit.rate, 0)}% / ${fmtDec(burst.crit.dmgPanel, 0)}%`],
    ['单次伤害', fmtDmg(stable.single), fmtDmg(burst.single)],
    ['主武器秒伤', fmtDmg(stable.dps), fmtDmg(burst.dps)],
  ];
  const factors = [
    `K ×${fmtDec(burst.damage.K, 2)}`,
    `能量 ×${fmtDec(burst.damage.energy, 2)}`,
    `诸恶 ×${fmtDec(burst.damage.zhuE, 2)}`,
    `罗生门 ×${fmtDec(burst.damage.luo, 2)}`,
    `群星 ×${fmtDec(burst.damage.group, 2)}`,
    `星座 ×${fmtDec(burst.damage.constellation, 2)}`,
    `闪电杯 ×${fmtDec(burst.damage.flash, 2)}`,
    `满溢 ×${fmtDec(burst.damage.manyi, 2)}`,
    `希露 ×${fmtDec(burst.damage.xilu, 2)}`,
    `Runload ×${fmtDec(burst.damage.runload, 2)}`,
    `终结技 ×${fmtDec(burst.damage.ult, 2)}`,
  ];
  return `<article class="result calibrated-result">
    <div class="result-head"><div><b>喷雾套 · 校准结果</b><span>${esc(core.saka.title)} · 按 A03 实测破数 · 全队增益</span></div></div>
    <div class="cal-pair-head"><span></span><span>稳定</span><span>全开</span></div>
    ${rows.map(([label, a, b]) => `<div class="cal-pair"><span>${label}</span><b>${a}</b><b>${b}</b></div>`).join('')}
    <details><summary>乘区明细</summary>
      <p class="factor-line">${factors.join(' · ')}</p>
      <p class="factor-line">过渡量：额外载弹 ${fmtDec(burst.ammo.extra, 0)}%，总载弹 ${fmtInt(burst.ammo.total)}，攻击面 ×${fmtDec(burst.attack.face, 2)}</p>
      <p class="factor-line">稳定与全开的暴击差来自康娜心意相通；苍之幻想诗 / 奇妙气息只进命中伤害，不进面板。</p>
      ${burst.warnings.length ? `<p class="factor-line">${esc(burst.warnings.join('；'))}</p>` : ''}
    </details>
  </article>`;
}

function renderSkillRef() {
  const withSkills = selectedItems().filter(item => item.skills.length);
  const total = withSkills.reduce((sum, item) => sum + item.skills.length, 0);
  const box = $('#skill-ref');
  box.hidden = total === 0;
  if (!total) return;
  $('#skill-ref-summary').textContent = `配装技能 ${total}（满级满破）`;
  $('#skill-ref-list').innerHTML = withSkills.map(item => `
    <div class="skill-ref-item"><b>${esc(item.title)}</b>
      ${item.skills.map(skill => `<p><b>${esc(skill.title)}</b>：${cleanText(skill.maxLvDesc || skill.desc)}</p>`).join('')}
    </div>`).join('');
}

function renderLoadout() {
  renderSlots();
  renderBuffs();
  updateCharacterCard();
  renderCharacterSkills();
  renderTalents();
  renderGen2Box();
  renderGranted();
  renderTraits();
  updateLoadoutMeta();
  renderCandidates();
  renderResults();
}

function renderCandidates() {
  const select = $('#candidate-type');
  if (!select) return;
  if (!select.dataset.ready) {
    const types = [...new Set(state.items.filter(i => i.type === 'weapon' && i.baseType).map(i => i.baseType))]
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    select.innerHTML = '<option value="all">全部类型</option>' + types.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    select.dataset.ready = '1';
  }
  const type = select.value || 'all';
  const current = selectedItems().reduce((sum, item) => sum + n(item.cost), 0);
  const limit = Math.max(1, n(state.weightLimit) || 288);
  const free = Math.max(...[0, 1, 2].map(slot => {
    const item = getSlotItem('weapon', slot);
    return limit - (current - (item ? n(item.cost) : 0));
  }));
  const list = state.items
    .filter(item => item.type === 'weapon' && ownedCount(item) > 0)
    .filter(item => type === 'all' || item.baseType === type)
    .filter(item => n(item.cost) <= free)
    .map(item => ({ item, dps: calcWeapon(item).dps, owned: ownedCount(item) }))
    .filter(entry => entry.dps > 0)
    .sort((a, b) => b.dps - a.dps)
    .slice(0, 8);
  $('#candidate-list').innerHTML = list.length ? list.map(({ item, dps, owned }) => `
    <div class="cand-row">
      ${imgTag(item)}
      <div class="cand-main"><b title="${esc(item.title)}">${esc(item.title)}</b><span>DPS ${fmtDmg(dps)} · 负重 ${fmtInt(item.cost)} · 库存 ×${owned}</span></div>
      <div class="cand-slots">${[0, 1, 2].map(slot => `<button type="button" data-cand-slot="${slot}" data-cand-uid="${item.uid}" aria-label="放入武器 ${slot + 1}">${slot + 1}</button>`).join('')}</div>
    </div>`).join('') : '<div class="empty">没有符合条件的已拥有武器</div>';
}

/* 喷雾套优化器 */
const OPT_EXCLUDE_KEY = 'bh2.optimize.excluded';
const optimizeState = { results: [], baseline: null, bests: null, token: 0, target: 'burst', excluded: new Set(), capNote: '', lockedTitles: new Set() };
try {
  const raw = JSON.parse(localStorage.getItem(OPT_EXCLUDE_KEY) || '[]');
  if (Array.isArray(raw)) raw.forEach(title => { if (typeof title === 'string' && title) optimizeState.excluded.add(title); });
} catch {}
function saveExcluded() {
  try { localStorage.setItem(OPT_EXCLUDE_KEY, JSON.stringify([...optimizeState.excluded])); } catch {}
}

let shopIndex = null;
function buildShopIndex() {
  shopIndex = new Map();
  for (const group of Object.values(state.shops?.sources || {})) {
    for (const title of group.items || []) if (title) shopIndex.set(title, group.label || '');
  }
  for (const [alias, title] of Object.entries(state.shops?.aliases || {})) {
    const label = shopIndex.get(title);
    if (label) shopIndex.set(alias, label);
  }
}
function shopSource(title) {
  return shopIndex?.get(title) || '';
}
function itemSource(item) {
  if (ownedCount(item) > 0) return '已有';
  return shopSource(item.title) || '抽取';
}
function sourceCategory(item) {
  const source = itemSource(item);
  return source === '已有' ? '已有' : source === '抽取' ? '抽取' : '可兑换';
}
function buildSourceCategory(items) {
  let rank = 0;
  for (const item of items) {
    const category = sourceCategory(item);
    rank = Math.max(rank, category === '已有' ? 0 : category === '可兑换' ? 1 : 2);
  }
  return rank === 0 ? '已有' : rank === 1 ? '可兑换' : '抽取';
}
function sourceAllowed(item, mode) {
  if (mode === 'owned') return ownedCount(item) > 0;
  if (mode === 'exchange') return ownedCount(item) > 0 || sourceCategory(item) === '可兑换';
  return true;
}
function supportScore(item) {
  if (['空想星灵·水瓶β', '罗生门·夜色无尽', '火力风暴'].includes(item.title)) return 1e6;
  const text = `${item.title} ${item.searchText || ''}`;
  let score = n(item.rarity) * 100;
  if (text.includes('喷雾')) score += 1000;
  if (text.includes('载弹') || text.includes('弹药上限')) score += 300;
  if (text.includes('全伤害')) score += 200;
  if (text.includes('攻击力')) score += 100;
  return score;
}
function updateExcludedLabel() {
  const label = $('#optimize-excluded');
  if (label) label.textContent = `已排除 ${optimizeState.excluded.size} 件`;
}
function excludeAllDraw() {
  for (const item of state.items) {
    if (ownedCount(item) > 0) continue;
    const relevant = (item.type === 'weapon' && String(item.baseType || '').startsWith('喷雾'))
      || (item.type === 'passiveSkill' && isSpraySupport(item));
    if (!relevant) continue;
    if (sourceCategory(item) === '抽取') optimizeState.excluded.add(item.title);
  }
  saveExcluded();
  updateExcludedLabel();
  runOptimize();
}

function engineItem(uid) {
  return uid ? state.byUid.get(Number(uid)) || null : null;
}
function uniqueByTitle(items) {
  const map = new Map();
  for (const item of items) {
    const old = map.get(item.title);
    if (!old || item.rarity > old.rarity || (item.rarity === old.rarity && item.id > old.id)) map.set(item.title, item);
  }
  return [...map.values()];
}
function combinations(items, size) {
  const out = [];
  const pick = (start, combo) => {
    if (combo.length === size) {
      out.push([...combo]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      combo.push(items[i]);
      pick(i + 1, combo);
      combo.pop();
    }
  };
  pick(0, []);
  return out;
}
function isSpraySupport(item) {
  if (['空想星灵·水瓶β', '罗生门·夜色无尽', '火力风暴'].includes(item.title)) return true;
  const text = `${item.title} ${item.searchText || ''}`;
  return text.includes('喷雾') || text.includes('载弹') || text.includes('弹药上限');
}
function optimizeGranted() {
  const granted = state.loadout.granted;
  const hasAny = granted && (granted.active || (granted.passives || []).some(Boolean));
  return hasAny ? granted : { active: '满溢之瓶', passives: ['活力链接', '瓶间共鸣', '信仰觅食'] };
}
function optimizeCore() {
  const ownedSaka = state.items.find(item => item.uid === A03_UID.saka && ownedCount(item) > 0)
    || state.items.find(item => item.title === '雷鸣萨迦' && ownedCount(item) > 0)
    || null;
  const currentWeapons = [0, 1, 2].map(slot => engineItem(state.loadout.weapons[slot]));
  const currentBadges = [0, 1, 2].map(slot => engineItem(state.loadout.badges[slot]));
  const sakaSlot = currentWeapons.findIndex(item => item?.title === '雷鸣萨迦');
  const mainSlot = sakaSlot >= 0 ? sakaSlot : 0;
  const saka = currentWeapons[mainSlot]?.title === '雷鸣萨迦' ? currentWeapons[mainSlot] : ownedSaka;
  const locks = state.loadout.locks || {};
  const supportSlots = [0, 1, 2].filter(slot => slot !== mainSlot);
  const lockedSupportSlots = supportSlots.filter(slot => locks[`weapon:${slot}`] && currentWeapons[slot]);
  const unlockedSupportSlots = supportSlots.filter(slot => !lockedSupportSlots.includes(slot));
  const lockedSupports = lockedSupportSlots.map(slot => currentWeapons[slot]);
  const supports = currentWeapons.filter((item, slot) => item && slot !== mainSlot);
  const lockedBadgeSlots = [0, 1, 2].filter(slot => locks[`passiveSkill:${slot}`] && currentBadges[slot]);
  const unlockedBadgeSlots = [0, 1, 2].filter(slot => !lockedBadgeSlots.includes(slot));
  const lockedBadges = lockedBadgeSlots.map(slot => currentBadges[slot]);
  const currentCostume = engineItem(state.loadout.costume);
  const currentBackup = engineItem(state.loadout.backup.costume);
  const currentPet = engineItem(state.loadout.pet);
  const gunner = currentCostume
    || state.items.find(item => item.uid === A03_UID.gunner && ownedCount(item) > 0)
    || state.items.find(item => item.title === '枪弹天使' && ownedCount(item) > 0)
    || null;
  const pet = currentPet
    || state.items.find(item => item.uid === A03_UID.pet && ownedCount(item) > 0)
    || state.items.find(item => item.title === '康娜霍德' && ownedCount(item) > 0)
    || null;
  return {
    saka, mainSlot, supportSlots, lockedSupportSlots, unlockedSupportSlots, lockedSupports, supports,
    currentWeapons, currentBadges, lockedBadgeSlots, unlockedBadgeSlots, lockedBadges,
    badges: currentBadges.filter(Boolean),
    costume: currentCostume || gunner,
    backupCostume: currentBackup || (gunner && ownedCount(gunner) >= 2 ? gunner : null),
    pet,
  };
}
function optimizeBuild(weapons, badges, core, breaks = MAX_BREAKS) {
  const granted = optimizeGranted();
  return {
    weapons: weapons.filter(Boolean),
    badges: badges.filter(Boolean),
    costume: core.costume,
    backupCostume: core.backupCostume,
    pet: core.pet,
    granted: { active: granted.active || null, passives: (granted.passives || []).filter(Boolean) },
    traits: state.traits,
    traitDefs: state.traitDefs,
    breaks,
    enhance: 99,
    characterId: 'akulia',
  };
}
function optimizeCost(weapons, badges, core) {
  return [...weapons, ...badges, core.costume, core.pet]
    .filter(Boolean)
    .reduce((sum, item) => sum + n(item.cost), 0);
}
function optimizeKey(weapons, badges) {
  return [...(weapons || []), ...(badges || [])]
    .filter(Boolean)
    .map(item => item.uid)
    .sort((a, b) => a - b)
    .join(',');
}
function optimizeResultDps(build, target) {
  return calcWithBuffs(build, target === 'burst' ? burstFlags(build) : stableFlags());
}

async function runOptimize() {
  const token = ++optimizeState.token;
  const target = $('#optimize-target').value;
  const scope = $('#optimize-scope').value;
  const sourceMode = $('#optimize-source').value || 'exchange';
  const core = optimizeCore();
  const status = text => { const el = $('#optimize-status'); if (el) el.textContent = text; };
  updateExcludedLabel();
  if (!core.saka) {
    status('没有已拥有的雷鸣萨迦');
    return;
  }
  const baseline = optimizeResultDps(optimizeBuild(core.currentWeapons, core.currentBadges, core), target);
  const lockedTitles = new Set([core.saka, ...core.lockedSupports].filter(Boolean).map(item => item.title));
  const lockedBadgeTitles = new Set(core.lockedBadges.map(item => item.title));
  optimizeState.lockedTitles = new Set([core.saka, ...core.lockedSupports, ...core.lockedBadges].filter(Boolean).map(item => item.title));
  const weaponMode = sourceMode === 'all' ? 'exchange' : sourceMode;
  const weaponPool = uniqueByTitle(state.items.filter(item =>
    item.type === 'weapon' && String(item.baseType || '').startsWith('喷雾') &&
    item.title !== '雷鸣萨迦' &&
    !optimizeState.excluded.has(item.title) &&
    !lockedTitles.has(item.title) &&
    sourceAllowed(item, weaponMode)
  ));
  const badgeBase = uniqueByTitle(state.items.filter(item =>
    item.type === 'passiveSkill' && isSpraySupport(item) &&
    !optimizeState.excluded.has(item.title) &&
    !lockedBadgeTitles.has(item.title) &&
    sourceAllowed(item, sourceMode)
  ));
  const badgePool = sourceMode === 'all'
    ? [...badgeBase].sort((a, b) => supportScore(b) - supportScore(a)).slice(0, 30)
    : badgeBase;
  optimizeState.capNote = sourceMode === 'all' ? '全部模式：徽章按相关度取前 30 件近似；支援武器仍按已有/可兑换' : '';
  const weaponCombos = combinations(weaponPool, core.unlockedSupportSlots.length);
  const badgeCombos = scope === 'badges' ? combinations(badgePool, core.unlockedBadgeSlots.length) : [[]];
  const total = weaponCombos.length * badgeCombos.length;
  const results = [];
  let done = 0;
  const resultsEl = $('#optimize-results');
  if (resultsEl) resultsEl.innerHTML = '<div class="empty">搜索中…</div>';
  status(`搜索 0 / ${total.toLocaleString()}…${optimizeState.capNote ? ' · ' + optimizeState.capNote : ''}`);
  await new Promise(resolve => setTimeout(resolve, 0));
  for (const weaponCombo of weaponCombos) {
    const weaponsBySlot = new Array(3).fill(null);
    weaponsBySlot[core.mainSlot] = core.saka;
    core.lockedSupportSlots.forEach(slot => { weaponsBySlot[slot] = core.currentWeapons[slot]; });
    core.unlockedSupportSlots.forEach((slot, index) => { weaponsBySlot[slot] = weaponCombo[index] || null; });
    for (const badgeCombo of badgeCombos) {
      if (token !== optimizeState.token) return;
      done++;
      const badgesBySlot = new Array(3).fill(null);
      if (scope === 'badges') {
        core.lockedBadgeSlots.forEach(slot => { badgesBySlot[slot] = core.currentBadges[slot]; });
        core.unlockedBadgeSlots.forEach((slot, index) => { badgesBySlot[slot] = badgeCombo[index] || null; });
      } else {
        [0, 1, 2].forEach(slot => { badgesBySlot[slot] = core.currentBadges[slot]; });
      }
      const weapons = weaponsBySlot.filter(Boolean);
      const badges = badgesBySlot.filter(Boolean);
      const cost = optimizeCost(weapons, badges, core);
      if (cost > 288) continue;
      const build = optimizeBuild(weapons, badges, core);
      const result = optimizeResultDps(build, target);
      if (!result.supported) continue;
      const source = buildSourceCategory([...weapons, ...badges, core.costume, core.pet].filter(Boolean));
      results.push({ weaponsBySlot, badgesBySlot, weapons, badges, cost, result, dps: result.totalDps, source });
      if (done % 300 === 0) {
        status(`搜索 ${done.toLocaleString()} / ${total.toLocaleString()}…${optimizeState.capNote ? ' · ' + optimizeState.capNote : ''}`);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }
  if (token !== optimizeState.token) return;
  results.sort((a, b) => b.dps - a.dps
    || (a.source === '已有' ? 0 : a.source === '可兑换' ? 1 : 2) - (b.source === '已有' ? 0 : b.source === '可兑换' ? 1 : 2)
    || a.cost - b.cost);
  const bests = { owned: null, exchange: null, draw: null, all: null };
  for (const entry of results) {
    if (!bests.all || entry.dps > bests.all.dps) bests.all = entry;
    if (entry.source === '抽取' && (!bests.draw || entry.dps > bests.draw.dps)) bests.draw = entry;
    if (entry.source !== '抽取' && (!bests.exchange || entry.dps > bests.exchange.dps)) bests.exchange = entry;
    if (entry.source === '已有' && (!bests.owned || entry.dps > bests.owned.dps)) bests.owned = entry;
  }
  optimizeState.results = results.slice(0, 20);
  optimizeState.baseline = baseline;
  optimizeState.bests = bests;
  optimizeState.target = target;
  renderOptimizeResults(optimizeState.results, baseline, core, target);
  status(`完成 ${results.length.toLocaleString()} 套${target === 'burst' ? '（全开）' : '（稳定）'}，按满破${optimizeState.capNote ? '；' + optimizeState.capNote : ''}`);
}

function renderOptimizeResults(results, baseline, core, target) {
  const baseDps = baseline?.supported ? baseline.totalDps : 0;
  const currentKey = optimizeKey(core.currentWeapons, core.currentBadges);
  const bests = optimizeState.bests;
  const bestLine = (label, entry) => {
    if (!entry) return `${label} —`;
    const delta = baseDps ? entry.dps / baseDps - 1 : 0;
    return `${label} ${fmtDmg(entry.dps)}（${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%）`;
  };
  const drawBest = bests?.draw || null;
  const summaryEl = $('#optimize-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `<span>${bestLine('已有最好', bests?.owned)}</span><span>${bestLine('可兑换最好', bests?.exchange)}</span><span>${bestLine('抽取最好', drawBest)}</span>`;
  }
  const baseLine = `<div class="opt-baseline">当前：${baseDps ? fmtDmg(baseDps) : '—'} / 秒${target === 'burst' ? '（全开）' : '（稳定）'} · 按满破</div>`;
  const rows = results.map((entry, index) => {
    const delta = baseDps ? entry.dps / baseDps - 1 : 0;
    const isCurrent = optimizeKey(entry.weaponsBySlot, entry.badgesBySlot) === currentKey;
    const approximate = entry.result.warnings.some(text => text.includes('近似') || text.includes('未实测'));
    const items = [...entry.weaponsBySlot, ...entry.badgesBySlot].filter(Boolean).map(item => {
      const owned = ownedCount(item) > 0;
      const locked = optimizeState.lockedTitles?.has(item.title);
      const source = itemSource(item);
      const x = !owned && !locked
        ? `<button class="opt-x" type="button" data-exclude-title="${esc(item.title)}" aria-label="排除 ${esc(item.title)}">×</button>`
        : '';
      return `<span class="opt-item${owned ? '' : ' is-unowned'}" title="${esc(`${item.title} · ${source}${locked ? ' · 锁定' : ''}`)}">
        ${imgTag(item, 'opt-icon')}${owned ? '' : '<span class="opt-unowned">未</span>'}${x}
      </span>`;
    }).join('');
    const sourceClass = entry.source === '已有' ? 'owned' : entry.source === '可兑换' ? 'exchange' : 'draw';
    return `<div class="opt-row${isCurrent ? ' is-current' : ''}">
      <div class="opt-items">${items}</div>
      <div class="opt-main">
        <b>${esc(entry.weapons.map(item => item.title).join(' + '))} <span class="opt-source is-${sourceClass}">${entry.source}</span></b>
        <span>${esc(entry.badges.map(item => item.title).join(' · '))} · 负重 ${fmtInt(entry.cost)}${approximate ? ' · 近似' : ''}</span>
      </div>
      <div class="opt-dps"><b>${fmtDmg(entry.dps)}</b><span>${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%</span></div>
      <button class="ghost-btn" type="button" data-opt-index="${index}">填入</button>
    </div>`;
  }).join('');
  const box = $('#optimize-results');
  if (box) box.innerHTML = baseLine + (rows || '<div class="empty">没有结果</div>');
}

function fillOptimizeResult(index) {
  const entry = optimizeState.results[index];
  if (!entry) return;
  const before = clone(state.loadout);
  const granted = optimizeGranted();
  state.loadout.granted = { active: granted.active || null, passives: (granted.passives || []).filter(Boolean) };
  state.loadout.weapons = entry.weaponsBySlot.map(item => item?.uid || null);
  state.loadout.badges = entry.badgesBySlot.map(item => item?.uid || null);
  renderLoadout();
  save();
  $('#optimize-dialog').close();
  const unowned = [...entry.weaponsBySlot, ...entry.badgesBySlot].filter(item => item && ownedCount(item) === 0).length;
  showToast(unowned ? `已填入（含未拥有 ${unowned} 件）` : '已填入优化配装', () => {
    state.loadout = before;
    renderLoadout();
    save();
  });
}

let toastTimer = 0;
function hideToast() {
  const toast = $('#toast');
  if (toast) toast.hidden = true;
}
function showToast(text, undo) {
  const toast = $('#toast');
  if (!toast) return;
  $('#toast-text').textContent = text;
  const action = $('#toast-action');
  action.hidden = !undo;
  action.onclick = () => {
    if (undo) undo();
    hideToast();
  };
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 8000);
}

function openOptimize() {
  const dialog = $('#optimize-dialog');
  if (!dialog.open) dialog.showModal();
  updateExcludedLabel();
  if (!optimizeState.results.length) runOptimize();
}


/* picker */
function openPicker(slot) {
  const [kind, index] = slotParts(slot);
  state.picker = { kind, index, q: '', shown: 80, owned: state.picker.owned !== false };
  $('#picker-search').value = '';
  const ownedBox = $('#picker-owned');
  if (ownedBox) ownedBox.checked = state.picker.owned;
  renderPicker();
  if (!pickerDialog.open) pickerDialog.showModal();
  requestAnimationFrame(() => $('#picker-search').focus());
}

function pickerList() {
  const { kind, index, q, owned } = state.picker;
  const slot = `${kind}:${index}`;
  const needle = q.trim().toLowerCase();
  const type = kind === 'backupWeapon' ? 'weapon'
    : kind === 'backupBadge' ? 'passiveSkill'
    : kind === 'backupCostume' ? 'costume'
    : kind === 'backupPet' ? 'pet'
    : kind;
  let list = state.items.filter(item => item.type === type);
  if (owned) list = list.filter(item => availableCount(item, slot) > 0);
  if (needle) {
    list = list.filter(item => `${item.title} ${item.id} ${item.baseType || ''}`.toLowerCase().includes(needle));
  }
  list.sort((a, b) => {
    const diff = availableCount(b, slot) - availableCount(a, slot);
    return diff || b.rarity - a.rarity || a.id - b.id;
  });
  return list;
}

function renderPicker(keepScroll = false) {
  const scroller = $('#picker-list');
  const scrollTop = keepScroll ? scroller.scrollTop : 0;
  const list = pickerList();
  const shown = Math.min(state.picker.shown, list.length);
  scroller.innerHTML = list.length ? list.slice(0, shown).map(item => {
    const avail = availableCount(item, `${state.picker.kind}:${state.picker.index}`);
    return `
    <button class="picker-row" type="button" data-pick-uid="${item.uid}">
      ${imgTag(item)}
      <div class="pr-main"><b>${esc(item.title)}</b><span>No.${item.id}${item.baseType ? ` · ${esc(item.baseType)}` : ''}${item.seriesText && item.seriesText !== '无' ? ` · ${esc(item.seriesText)}` : ''}</span></div>
      <span class="pr-owned${avail ? '' : ' is-none'}">${avail ? `×${avail}` : '未拥有'}</span>
      <span class="pr-rarity">${item.rarity}★</span>
    </button>`;
  }).join('') : '<div class="empty">没有可用的已拥有装备</div>';
  $('#picker-more').hidden = list.length <= shown;
  scroller.scrollTop = scrollTop;
}

function selectPickerItem(uid) {
  const item = state.byUid.get(Number(uid));
  if (!item) return;
  setSlotUid(state.picker.kind, state.picker.index, item.uid);
  pickerDialog.close();
  renderLoadout();
  save();
}

function removeSlot(slot) {
  const [kind, index] = slotParts(slot);
  setSlotUid(kind, index, null);
  if (state.loadout.locks) delete state.loadout.locks[slot];
  renderLoadout();
  save();
}

/* events */
function bindEvents() {
  bindGuides();
  bindEquipCard();
  let searchTimer;
  $('#search-input').addEventListener('input', event => {
    const value = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.dex.q = value;
      state.dex.shown = 120;
      renderDex();
    }, 120);
  });

  $('#type-seg').addEventListener('click', event => {
    const button = event.target.closest('[data-type]');
    if (!button) return;
    state.dex.type = button.dataset.type;
    state.dex.baseType = 'all';
    state.dex.shown = 120;
    $$('#type-seg [data-type]').forEach(b => b.classList.toggle('is-active', b === button));
    const baseSelect = $('#base-select');
    baseSelect.value = 'all';
    baseSelect.hidden = !(state.dex.type === 'all' || state.dex.type === 'weapon');
    renderDex();
  });

  $('#rarity-select').addEventListener('change', event => {
    state.dex.rarity = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#base-select').addEventListener('change', event => {
    state.dex.baseType = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#series-select').addEventListener('change', event => {
    state.dex.series = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#sort-select').addEventListener('change', event => {
    state.dex.sort = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#dex-owned').addEventListener('change', event => {
    state.dex.owned = event.target.checked;
    state.dex.shown = 120;
    renderDex();
  });

  $('#dex-grid').addEventListener('click', event => {
    const card = event.target.closest('[data-uid]');
    if (card) openDetail(card.dataset.uid);
  });

  const observer = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting || state.tab !== 'dex') return;
    const list = dexList();
    if (state.dex.shown < list.length) {
      state.dex.shown += 120;
      renderDex();
    }
  }, { rootMargin: '500px' });
  observer.observe($('#dex-sentinel'));

  $('#tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    state.tab = button.dataset.tab;
    $$('.tab').forEach(tab => tab.classList.toggle('is-active', tab === button));
    $('#dex-panel').hidden = state.tab !== 'dex';
    $('#loadout-panel').hidden = state.tab !== 'loadout';
    $('#guides-panel').hidden = state.tab !== 'guides';
    if (state.tab === 'loadout') renderLoadout();
    if (state.tab === 'guides') showGuides();
  });

  detail.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) {
      detail.close();
      return;
    }
    const target = event.target.closest('[data-uid]');
    if (target) {
      openDetail(target.dataset.uid);
      return;
    }
    if (event.target === detail) detail.close();
  });

  $('#loadout-panel').addEventListener('click', event => {
    const lockBtn = event.target.closest('[data-lock]');
    if (lockBtn) {
      const slot = lockBtn.dataset.lock;
      state.loadout.locks = state.loadout.locks || {};
      if (state.loadout.locks[slot]) delete state.loadout.locks[slot];
      else state.loadout.locks[slot] = true;
      optimizeState.results = [];
      optimizeState.baseline = null;
      optimizeState.bests = null;
      renderSlots();
      save();
      return;
    }
    const detailBtn = event.target.closest('[data-detail]');
    if (detailBtn) {
      openDetail(detailBtn.dataset.detail);
      return;
    }
    const pickBtn = event.target.closest('[data-pick]');
    if (pickBtn) {
      openPicker(pickBtn.dataset.pick);
      return;
    }
    const empty = event.target.closest('[data-slot]');
    if (empty) {
      openPicker(empty.dataset.slot);
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) removeSlot(remove.dataset.remove);
  });

  $('#loadout-panel').addEventListener('input', event => {
    const levelInput = event.target.closest('[data-level]');
    if (levelInput) {
      const [kind, index] = slotParts(levelInput.dataset.level);
      const item = getSlotItem(kind, index);
      if (!item) return;
      state.loadout.levels[item.uid] = Math.round(n(levelInput.value));
      const sub = levelInput.closest('.slot')?.querySelector('.slot-sub');
      if (sub && item.type === 'weapon') sub.textContent = `攻击 ${fmtInt(itemStat(item, 'damage', levelOf(item)))}`;
      if (sub && item.type === 'costume') sub.textContent = `HP ${fmtInt(itemStat(item, 'hp', levelOf(item)))}`;
      renderResults();
      save();
      return;
    }
    const multInput = event.target.closest('[data-mult]');
    if (multInput) {
      const [kind, index] = slotParts(multInput.dataset.mult);
      const item = getSlotItem(kind, index);
      if (!item) return;
      state.loadout.mults[item.uid] = Math.max(0, n(multInput.value));
      renderResults();
      save();
      return;
    }
    const buffInput = event.target.closest('[data-buff]');
    if (buffInput) {
      state.buffs[buffInput.dataset.buff] = n(buffInput.value);
      renderResults();
      save();
    }
  });

  $('#loadout-panel').addEventListener('change', event => {
    const levelInput = event.target.closest('[data-level]');
    if (!levelInput) return;
    const [kind, index] = slotParts(levelInput.dataset.level);
    const item = getSlotItem(kind, index);
    if (!item) return;
    levelInput.value = levelOf(item);
    renderSlots();
    renderResults();
    save();
  });

  $('#character-skills').addEventListener('input', event => {
    const valueInput = event.target.closest('[data-char-value]');
    if (valueInput) {
      state.characterSkills[Number(valueInput.dataset.charValue)].value = n(valueInput.value);
      updateLoadoutMeta();
      renderResults();
      save();
      return;
    }
    const uptimeInput = event.target.closest('[data-char-uptime]');
    if (uptimeInput) {
      state.characterSkills[Number(uptimeInput.dataset.charUptime)].uptime = clamp(n(uptimeInput.value), 0, 100);
      updateLoadoutMeta();
      renderResults();
      save();
    }
  });

  $('#character-skills').addEventListener('change', event => {
    const box = event.target.closest('[data-char-skill]');
    if (!box) return;
    state.characterSkills[Number(box.dataset.charSkill)].enabled = box.checked;
    renderCharacterSkills();
    updateLoadoutMeta();
    renderResults();
    save();
  });

  $('#character-select').addEventListener('change', event => {
    state.characterId = event.target.value;
    applyTalentRows(state.characterId, null);
    updateCharacterCard();
    renderTalents();
    updateLoadoutMeta();
    renderCandidates();
    renderResults();
    save();
  });

  $('#talent-list').addEventListener('change', event => {
    const check = event.target.closest('[data-talent-index]');
    if (check) state.talentRows[Number(check.dataset.talentIndex)].enabled = check.checked;
    const num = event.target.closest('[data-talent-value]');
    if (num) state.talentRows[Number(num.dataset.talentValue)].value = n(num.value);
    renderTalents();
    updateLoadoutMeta();
    renderCandidates();
    renderResults();
    save();
  });

  $('#trait-panel').addEventListener('input', event => {
    const input = event.target.closest('[data-trait]');
    if (!input) return;
    const name = input.dataset.trait;
    const def = state.traitDefs.find(item => item.name === name);
    if (!def) return;
    const layer = clamp(Math.round(n(input.value)), 0, def.props.length);
    state.traits[name] = layer;
    const cell = input.closest('.trait-row')?.querySelector('.trait-value');
    if (cell) {
      const cat = traitCategory(name);
      cell.textContent = layer && cat ? fmtPct(n(def.props[layer - 1]) * 100) : (layer ? '不计伤害' : '');
    }
    const layers = Object.values(state.traits).reduce((sum, value) => sum + n(value), 0);
    $('#trait-total').textContent = `${layers} 层`;
    updateLoadoutMeta();
    renderResults();
    save();
  });

  $('#weight-limit').addEventListener('input', event => {
    state.weightLimit = Math.max(1, n(event.target.value) || 288);
    updateLoadoutMeta();
    save();
  });
  $('#loadout-name').addEventListener('input', event => {
    state.loadoutName = event.target.value;
    const option = $('#loadout-select')?.selectedOptions?.[0];
    if (option) option.textContent = state.loadoutName || '未命名';
    save();
  });
  $('#loadout-select').addEventListener('change', event => {
    snapshotCurrent();
    applyEntry(Number(event.target.value));
    save();
  });
  $('#loadout-add').addEventListener('click', () => {
    snapshotCurrent();
    state.loadouts.push(newLoadoutEntry());
    applyEntry(state.loadouts.length - 1);
    save();
  });
  $('#loadout-copy').addEventListener('click', () => {
    snapshotCurrent();
    const copy = clone(state.loadouts[state.activeLoadout]);
    copy.name = `${state.loadoutName || '配装'} 副本`;
    state.loadouts.push(copy);
    applyEntry(state.loadouts.length - 1);
    save();
  });
  $('#loadout-del').addEventListener('click', () => {
    if (state.loadouts.length <= 1) return;
    if (!confirm(`删除「${state.loadoutName || '当前配装'}」？`)) return;
    state.loadouts.splice(state.activeLoadout, 1);
    applyEntry(Math.min(state.activeLoadout, state.loadouts.length - 1));
    save();
  });
  $('#candidate-type').addEventListener('change', renderCandidates);
  $('#candidate-list').addEventListener('click', event => {
    const button = event.target.closest('[data-cand-slot]');
    if (!button) return;
    const item = state.byUid.get(Number(button.dataset.candUid));
    const slot = Number(button.dataset.candSlot);
    if (!item || availableCount(item, `weapon:${slot}`) <= 0) return;
    const current = selectedItems().reduce((sum, it) => sum + n(it.cost), 0);
    const old = getSlotItem('weapon', slot);
    const limit = Math.max(1, n(state.weightLimit) || 288);
    if (current - (old ? n(old.cost) : 0) + n(item.cost) > limit) return;
    setSlotUid('weapon', slot, item.uid);
    renderLoadout();
    save();
  });
  $('#optimize-open').addEventListener('click', openOptimize);
  $('#optimize-close').addEventListener('click', () => $('#optimize-dialog').close());
  $('#optimize-run').addEventListener('click', () => runOptimize());
  $('#optimize-results').addEventListener('click', event => {
    const exclude = event.target.closest('[data-exclude-title]');
    if (exclude) {
      optimizeState.excluded.add(exclude.dataset.excludeTitle);
      saveExcluded();
      updateExcludedLabel();
      runOptimize();
      return;
    }
    const button = event.target.closest('[data-opt-index]');
    if (button) fillOptimizeResult(Number(button.dataset.optIndex));
  });
  $('#optimize-exclude-draw').addEventListener('click', excludeAllDraw);
  $('#optimize-clear-excluded').addEventListener('click', () => {
    optimizeState.excluded.clear();
    saveExcluded();
    updateExcludedLabel();
    runOptimize();
  });
  $('#optimize-dialog').addEventListener('click', event => {
    if (event.target.id === 'optimize-dialog') event.target.close();
  });
  $('#grant-btn-active').addEventListener('click', () => openGrantPicker('主动', 'active'));
  for (let i = 0; i < 3; i++) {
    $(`#grant-btn-${i}`).addEventListener('click', () => openGrantPicker('被动', i));
  }
  $('#grant-list').addEventListener('click', event => {
    const row = event.target.closest('[data-grant-title]');
    if (row) selectGrant(row.dataset.grantTitle);
  });
  $('#grant-close').addEventListener('click', () => $('#grant-dialog').close());
  $('#grant-dialog').addEventListener('click', event => {
    if (event.target.id === 'grant-dialog') event.target.close();
  });

  $('#reset-buffs').addEventListener('click', () => {
    for (const buff of BUFFS) state.buffs[buff.key] = 0;
    renderBuffs();
    renderResults();
    save();
  });

  $('#picker-search').addEventListener('input', event => {
    state.picker.q = event.target.value;
    state.picker.shown = 80;
    renderPicker();
  });
  $('#picker-owned').addEventListener('change', event => {
    state.picker.owned = event.target.checked;
    state.picker.shown = 80;
    renderPicker();
  });
  $('#picker-list').addEventListener('click', event => {
    const row = event.target.closest('[data-pick-uid]');
    if (row) selectPickerItem(row.dataset.pickUid);
  });
  $('#picker-more').addEventListener('click', () => {
    state.picker.shown += 100;
    renderPicker(true);
  });
  $('#picker-close').addEventListener('click', () => pickerDialog.close());
  pickerDialog.addEventListener('click', event => {
    if (event.target === pickerDialog) pickerDialog.close();
  });
}

/* persistence */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function blankLoadout() {
  return {
    weapons: [null, null, null], badges: [null, null, null], costume: null, pet: null,
    backup: { weapons: [null, null, null], badges: [null, null, null], costume: null, pet: null },
    granted: { active: null, passives: [null, null, null] },
    levels: {}, mults: {},
    locks: {},
  };
}
function defaultBuffs() {
  return Object.fromEntries(BUFFS.map(buff => [buff.key, 0]));
}
function newLoadoutEntry(name) {
  return {
    name: name || `配装 ${state.loadouts.length + 1}`,
    weightLimit: 288,
    loadout: blankLoadout(),
    buffs: defaultBuffs(),
    traits: {},
    characterSkills: CHARACTER_SKILLS.map(skill => ({ ...skill })),
    characterId: '',
    talentRows: [],
  };
}
function applyTraits(saved) {
  state.traits = {};
  for (const def of state.traitDefs) {
    const value = saved && saved[def.name] !== undefined ? n(saved[def.name]) : (DEFAULT_TRAITS[def.name] || 0);
    state.traits[def.name] = clamp(Math.round(value), 0, def.props.length);
  }
}
function normalizeSavedLoadout(saved) {
  const valid = uid => Number.isFinite(Number(uid)) && uid !== null && state.byUid.has(Number(uid));
  const out = blankLoadout();
  out.weapons = [0, 1, 2].map(i => valid(saved?.weapons?.[i]) ? Number(saved.weapons[i]) : null);
  out.badges = [0, 1, 2].map(i => valid(saved?.badges?.[i]) ? Number(saved.badges[i]) : null);
  out.costume = valid(saved?.costume) ? Number(saved.costume) : null;
  out.pet = valid(saved?.pet) ? Number(saved.pet) : null;
  out.backup = {
    weapons: [0, 1, 2].map(i => valid(saved?.backup?.weapons?.[i]) ? Number(saved.backup.weapons[i]) : null),
    badges: [0, 1, 2].map(i => valid(saved?.backup?.badges?.[i]) ? Number(saved.backup.badges[i]) : null),
    costume: valid(saved?.backup?.costume) ? Number(saved.backup.costume) : null,
    pet: valid(saved?.backup?.pet) ? Number(saved.backup.pet) : null,
  };
  out.granted = {
    active: typeof saved?.granted?.active === 'string' ? saved.granted.active : null,
    passives: [0, 1, 2].map(i => typeof saved?.granted?.passives?.[i] === 'string' ? saved.granted.passives[i] : null),
  };
  for (const [uid, value] of Object.entries(saved?.levels || {})) {
    if (state.byUid.has(Number(uid)) && Number.isFinite(Number(value))) out.levels[uid] = Number(value);
  }
  for (const [uid, value] of Object.entries(saved?.mults || {})) {
    if (state.byUid.has(Number(uid)) && Number.isFinite(Number(value))) out.mults[uid] = Number(value);
  }
  out.locks = {};
  for (const [slot, locked] of Object.entries(saved?.locks || {})) {
    if (locked === true && /^(weapon|passiveSkill|costume|pet|backupWeapon|backupBadge|backupCostume|backupPet):\d+$/.test(slot)) {
      out.locks[slot] = true;
    }
  }
  return out;
}
function entryFromSaved(saved) {
  const entry = newLoadoutEntry(saved?.name || saved?.loadoutName || '配装 1');
  entry.weightLimit = n(saved?.weightLimit) || 288;
  entry.loadout = normalizeSavedLoadout(saved?.loadout || {});
  entry.buffs = { ...defaultBuffs(), ...(saved?.buffs || {}) };
  entry.traits = { ...(saved?.traits || {}) };
  entry.characterSkills = CHARACTER_SKILLS.map((base, index) => ({ ...base, ...(saved?.characterSkills?.[index] || {}) }));
  entry.characterId = saved?.characterId || '';
  entry.talentRows = Array.isArray(saved?.talentRows) ? saved.talentRows : [];
  return entry;
}
function snapshotCurrent() {
  const entry = state.loadouts[state.activeLoadout];
  if (!entry) return;
  entry.name = state.loadoutName || entry.name;
  entry.weightLimit = state.weightLimit;
  entry.loadout = clone(state.loadout);
  entry.buffs = { ...state.buffs };
  entry.traits = { ...state.traits };
  entry.characterSkills = state.characterSkills.map(skill => ({ ...skill }));
  entry.characterId = state.characterId;
  entry.talentRows = state.talentRows.map(row => ({ key: row.key, enabled: row.enabled, value: row.value }));
}
function applyEntry(index) {
  const entry = state.loadouts[index];
  if (!entry) return;
  state.activeLoadout = index;
  state.loadoutName = entry.name;
  state.weightLimit = n(entry.weightLimit) || 288;
  state.loadout = clone(entry.loadout);
  state.buffs = { ...defaultBuffs(), ...entry.buffs };
  applyTraits(entry.traits);
  state.characterSkills = CHARACTER_SKILLS.map((base, i) => ({ ...base, ...(entry.characterSkills?.[i] || {}) }));
  state.characterId = entry.characterId || '';
  applyTalentRows(state.characterId, entry.talentRows);
  renderLoadoutSelect();
  renderLoadout();
}
function renderLoadoutSelect() {
  const select = $('#loadout-select');
  if (!select) return;
  select.innerHTML = state.loadouts.map((entry, index) => `<option value="${index}">${esc(entry.name || `配装 ${index + 1}`)}</option>`).join('');
  select.value = String(state.activeLoadout);
}
function save() {
  try {
    snapshotCurrent();
    localStorage.setItem(LS_KEY, JSON.stringify({
      loadouts: state.loadouts,
      activeLoadout: state.activeLoadout,
    }));
  } catch {}
}

function restore() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    if (Array.isArray(raw.loadouts) && raw.loadouts.length) {
      state.loadouts = raw.loadouts.map(entryFromSaved);
      state.activeLoadout = clamp(Math.round(n(raw.activeLoadout)), 0, state.loadouts.length - 1);
    } else {
      state.loadouts = [entryFromSaved(raw)];
      state.activeLoadout = 0;
    }
    const entry = state.loadouts[state.activeLoadout];
    state.loadoutName = entry.name;
    state.weightLimit = entry.weightLimit;
    state.loadout = clone(entry.loadout);
    state.buffs = { ...defaultBuffs(), ...entry.buffs };
    applyTraits(entry.traits);
    state.characterSkills = CHARACTER_SKILLS.map((base, i) => ({ ...base, ...(entry.characterSkills?.[i] || {}) }));
    state.characterId = entry.characterId || '';
    applyTalentRows(state.characterId, entry.talentRows);
  } catch {
    state.loadouts = [newLoadoutEntry('配装 1')];
    state.activeLoadout = 0;
    state.buffs = defaultBuffs();
    applyTraits(null);
    state.characterId = '';
    state.talentRows = [];
  }
}

/* 装备图鉴卡：详情直接展示这张卡 */
const cardCache = new Map(); // uid -> { blob, url }
let cardToken = 0;

function cardStats(item) {
  const out = [];
  const maxLv = item.maxlv || 1;
  if (item.type === 'weapon') {
    out.push({ label: '满级攻击', value: fmtInt(itemStat(item, 'damage', maxLv)) });
    out.push({ label: '载弹', value: fmtDec(itemStat(item, 'ammo', maxLv), 1) });
    out.push({ label: '攻速', value: fmtDec(itemStat(item, 'fireRate', maxLv), 2) });
    out.push({ label: '暴击率', value: fmtPct(item.criticalRate * 100, 0) });
    if (item.multiShootLineNum > 1) out.push({ label: '弹片', value: fmtInt(item.multiShootLineNum) });
  } else if (item.type === 'costume') {
    out.push({ label: '满级生命', value: fmtInt(itemStat(item, 'hp', maxLv)) });
  } else if (item.type === 'pet' && item.criticalRate) {
    out.push({ label: '暴击率', value: fmtPct(item.criticalRate * 100, 1) });
  }
  if (item.cost) out.push({ label: '负重', value: fmtInt(item.cost) });
  return out;
}

async function buildEquipCard(item) {
  if (cardCache.has(item.uid)) return cardCache.get(item.uid);
  const poster = item.posterId > 0 ? (item.posters || []).find(p => p.id === item.posterId) || {} : null;
  const canvas = await drawEquipCard(item, {
    iconUrl: iconSrc(item.img)?.local,
    typeLabel: TYPE_LABEL[item.type] || '',
    damageLabel: item.damageType && item.damageType !== 'none' ? DAMAGE_LABEL[item.damageType] : '',
    damageLabelOf: t => (t && t !== 'none' ? DAMAGE_LABEL[t] || '' : ''),
    stats: cardStats(item),
    version: state.version,
    art: poster ? { url: `/proxy/awaken/${item.posterId}`, name: poster.name, desc: poster.desc } : null,
  });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const card = { blob, url: URL.createObjectURL(blob) };
  cardCache.set(item.uid, card);
  return card;
}

async function showEquipCard(item) {
  const token = ++cardToken;
  try {
    const card = await buildEquipCard(item);
    if (token !== cardToken || !detail.open) return;
    $('.card-preview', detail).innerHTML = `<img src="${card.url}" alt="${esc(item.title)} 图鉴卡">`;
    $('[data-card-copy]', detail).disabled = false;
    const dl = $('[data-card-dl]', detail);
    dl.href = card.url;
    dl.removeAttribute('aria-disabled');
  } catch (err) {
    console.error(err);
    if (token === cardToken) $('.card-preview', detail).innerHTML = '<div class="empty">图鉴卡生成失败</div>';
  }
}

function bindEquipCard() {
  detail.addEventListener('click', event => {
    const copy = event.target.closest('[data-card-copy]');
    if (!copy) return;
    const card = [...cardCache.values()].find(c => c.url === $('[data-card-dl]', detail)?.href);
    if (card) copyImage(copy, card.blob, card.url);
  });
}

/* guides：米游社「攻略组崩崩泥头车」最新一期，点选即看 */
const GUIDE_VIEWS = [
  { key: 'build', label: '星灵配装' },
  { key: 'tier', label: '节奏榜' },
  { key: 'link', label: '使魔 Link' },
  { key: 'review', label: '装备测评' },
  { key: 'wish', label: '祈愿解析' },
  { key: 'mow', label: '割草搭配' },
];
const GUIDE_PREF_KEY = 'bh2.guides.pref';
const guides = { list: null, local: [], loading: null, error: '', posts: new Map(), postLoading: new Map(), pref: { view: 'build', star: '', review: '' } };
try { Object.assign(guides.pref, JSON.parse(localStorage.getItem(GUIDE_PREF_KEY) || '{}')); } catch {}
function saveGuidePref() {
  try { localStorage.setItem(GUIDE_PREF_KEY, JSON.stringify(guides.pref)); } catch {}
}

function guideImg(src, size = 'full') {
  return `/proxy/guide-img?s=${size}&u=${encodeURIComponent(src)}`;
}
function fmtDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
function guideReviewName(title) {
  const m = String(title).match(/【([^】]+?)·(?:测评|圣痕)】/);
  return m ? m[1].trim() : String(title);
}
function guideSection(key) {
  return guides.list?.sections.find(sec => sec.key === key);
}

function loadLocalGuides() {
  return fetch('/data/local-guides.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : []))
    .then(list => { guides.local = Array.isArray(list) ? list.filter(g => g && g.key && g.file) : []; })
    .catch(() => { guides.local = []; });
}

function loadGuides(force = false) {
  if (guides.loading) return guides.loading;
  const local = loadLocalGuides();
  if (guides.list && !force) return Promise.resolve(guides.list);
  guides.error = '';
  guides.loading = fetch(`/api/guides${force ? '?refresh=1' : ''}`)
    .then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      guides.list = data;
      if (force) guides.posts.clear();
      return data;
    })
    .catch(err => {
      guides.error = err.message || '加载失败';
      return guides.list;
    })
    .then(async data => { await local; return data; })
    .finally(() => { guides.loading = null; });
  return guides.loading;
}

function loadGuidePost(id, force = false) {
  if (guides.posts.has(id)) return Promise.resolve(guides.posts.get(id));
  if (guides.postLoading.has(id)) return guides.postLoading.get(id);
  const job = fetch(`/api/guides/post/${id}${force ? '?refresh=1' : ''}`)
    .then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      guides.posts.set(id, data);
      return data;
    })
    .finally(() => guides.postLoading.delete(id));
  guides.postLoading.set(id, job);
  return job;
}

const DARK_INK = /^#(?:[0-3][0-9a-f]){3}$/i;
function guideInline(text, attrs = {}) {
  let html = esc(text);
  if (attrs.bold) html = `<b>${html}</b>`;
  if (attrs.color && !DARK_INK.test(attrs.color)) html = `<span class="hl">${html}</span>`;
  if (attrs.link && /^https?:\/\//.test(attrs.link)) html = `<a href="${esc(attrs.link)}" target="_blank" rel="noopener">${html}</a>`;
  return html;
}

// 米游社正文是 Quill delta：行属性挂在换行符上
function renderGuideOps(ops, title = '泥头车攻略') {
  const blocks = [];
  const total = ops.filter(op => op.insert?.image).length;
  let imgNo = 0;
  let line = [];
  const endLine = (attrs = {}) => {
    const html = line.join('');
    line = [];
    if (!html.replace(/<[^>]+>/g, '').trim()) return;
    if (attrs.header === 1) blocks.push(`<h3>${html}</h3>`);
    else if (attrs.header) blocks.push(`<h4>${html}</h4>`);
    else if (attrs.list) blocks.push(`<p class="li">${html}</p>`);
    else blocks.push(`<p>${html}</p>`);
  };
  for (const op of ops) {
    const ins = op.insert;
    if (typeof ins === 'string') {
      const parts = ins.split('\n');
      parts.forEach((part, i) => {
        if (part) line.push(guideInline(part, op.attributes));
        if (i < parts.length - 1) endLine(op.attributes);
      });
    } else if (ins?.image) {
      endLine();
      imgNo++;
      blocks.push(guideImage(ins.image, { name: total > 1 ? `${title}-${imgNo}` : title }));
    } else if (ins?.divider) {
      endLine();
      blocks.push('<hr>');
    }
  }
  endLine();
  return blocks.join('');
}

function safeName(text) {
  return String(text).replace(/[【】\[\]\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function guideImage(src, { eager = false, name = '泥头车攻略' } = {}) {
  const ext = (src.match(/\.(png|jpe?g|gif|webp)(?:$|\?)/i)?.[1] || 'png').toLowerCase().replace('jpeg', 'jpg');
  const file = `${safeName(name)}.${ext}`;
  const local = src.startsWith('/');
  return `<figure class="guide-img">
    <a href="${esc(src)}" target="_blank" rel="noopener" title="打开原图"><img src="${local ? esc(src) : guideImg(src)}" alt=""${eager ? '' : ' loading="lazy"'}></a>
    <figcaption class="img-tools">
      <button type="button" data-img-copy="${esc(src)}" title="复制图片到剪贴板"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg><span>复制</span></button>
      <a href="${local ? esc(src) : guideImg(src, 'orig')}" download="${esc(file)}" title="下载原图"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg><span>下载</span></a>
    </figcaption>
  </figure>`;
}

async function copyGuideImage(btn) {
  // 剪贴板只稳定支持 png：先取原图，不是 png 就用 canvas 转一下
  const src = btn.dataset.imgCopy;
  const url = src.startsWith('/') ? src : guideImg(src, 'orig');
  const blob = fetch(url).then(r => r.blob()).then(async b => {
    if (b.type === 'image/png') return b;
    const bmp = await createImageBitmap(b);
    const canvas = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  });
  return copyImage(btn, blob, url);
}

async function copyImage(btn, pngBlob, fallbackSrc) {
  const label = $('span', btn);
  const done = text => {
    label.textContent = text;
    btn.classList.toggle('is-done', text === '已复制');
    setTimeout(() => { label.textContent = '复制'; btn.classList.remove('is-done'); }, 1600);
  };
  try {
    label.textContent = '复制中…';
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    done('已复制');
  } catch (err) {
    // 兜底：浏览器不给剪贴板图片权限时，选中一张 <img> 走老式复制
    console.warn('剪贴板接口不可用，改用选中复制', err);
    const holder = Object.assign(document.createElement('div'), { contentEditable: 'true' });
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    const img = new Image();
    img.src = new URL(fallbackSrc, location.href).href;
    holder.append(img);
    document.body.append(holder);
    try {
      await img.decode().catch(() => {});
      const range = document.createRange();
      range.selectNode(img);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      done(document.execCommand('copy') ? '已复制' : '复制失败');
      sel.removeAllRanges();
    } catch {
      done('复制失败');
    } finally {
      holder.remove();
    }
  }
}

function guidePostMeta(post) {
  return `<div class="guide-meta">${esc(post.title)} · ${fmtDate(post.date)} · <a href="${esc(post.url)}" target="_blank" rel="noopener">米游社原帖</a></div>`;
}

function guideViews() {
  return [...GUIDE_VIEWS.filter(v => guideSection(v.key)), ...guides.local.map(g => ({ key: g.key, label: g.label || g.title }))];
}

function renderGuideSeg() {
  const views = guideViews();
  if (!views.some(v => v.key === guides.pref.view) && views.length) guides.pref.view = views[0].key;
  $('#guide-seg').innerHTML = views.map(v =>
    `<button type="button" role="tab" data-gview="${v.key}" class="${v.key === guides.pref.view ? 'is-active' : ''}" aria-selected="${v.key === guides.pref.view}">${v.label}</button>`).join('');
}

function renderBuildView(post) {
  const groups = post.builds || [];
  const all = groups.flatMap(g => g.stars.map((star, i) => ({ ...star, label: star.name || `${g.name || '图'} ${i + 1}`, group: g.name })));
  if (!all.length) return `${guidePostMeta(post)}<div class="guide-body">${renderGuideOps(post.ops, post.title)}</div>`;
  let current = all.find(s => s.label === guides.pref.star) || all[0];
  const idx = all.indexOf(current);
  const chips = groups.map(g => `<div class="star-group"><span class="star-group-name">${esc(g.name || '配装')}</span><div class="star-chips">${g.stars.map((star, i) => {
    const label = star.name || `${g.name || '图'} ${i + 1}`;
    return `<button type="button" class="star-chip${label === current.label ? ' is-active' : ''}" data-star="${esc(label)}">${esc(label)}</button>`;
  }).join('')}</div></div>`).join('');
  // 预载前后两张，切换时不用等
  [all[(idx + 1) % all.length], all[(idx - 1 + all.length) % all.length]].forEach(s => { new Image().src = guideImg(s.image); });
  return `${guidePostMeta(post)}
    <div class="star-layout">
    <div class="star-picker">${chips}</div>
    <div class="star-view">
      <div class="star-view-head">
        <button type="button" class="icon-btn" data-star-step="-1" aria-label="上一个"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
        <b>${esc(current.label)}${current.group ? `<span>${esc(current.group)}</span>` : ''}</b>
        <button type="button" class="icon-btn" data-star-step="1" aria-label="下一个"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
      ${guideImage(current.image, { eager: true, name: `${post.title}-${current.label}` })}
      <div class="star-hint">${idx + 1} / ${all.length} · 点图看原图 · 键盘 ← → 切换</div>
    </div>
    </div>`;
}

function renderReviewView(section) {
  const posts = section.posts;
  const current = posts.find(p => p.id === guides.pref.review) || posts[0];
  const chips = posts.length > 1
    ? `<div class="star-chips review-chips">${posts.map(p => `<button type="button" class="star-chip${p.id === current.id ? ' is-active' : ''}" data-review="${esc(p.id)}">${esc(guideReviewName(p.title))}</button>`).join('')}</div>`
    : '';
  const post = guides.posts.get(current.id);
  return { chips, id: current.id, post };
}

function renderGuideHeader() {
  const list = guides.list;
  $('#guides-version').textContent = list?.version ? `${list.version} 版本` : '';
  $('#guides-source').innerHTML = list
    ? `来源：米游社 <a href="${esc(list.authorUrl)}" target="_blank" rel="noopener">${esc(list.author)}</a> · 每类只保留最新一期 · ${fmtDate(list.fetchedAt)} 更新${list.stale ? ' · <span class="warn">米游社连不上，显示的是缓存</span>' : ''}${guides.error ? ` · <span class="warn">${esc(guides.error)}</span>` : ''}`
    : guides.loading ? '来源：米游社 · 正在拉取…' : `<span class="warn">${esc(guides.error || '米游社暂时连不上')}</span>，只显示本地收藏`;
}

function renderLocalGuide(g) {
  return `<div class="guide-meta">${esc(g.title)}${g.source ? ` · ${esc(g.source)}` : ''}${g.date ? ` · ${esc(g.date)} 收录` : ''}</div>
    <div class="guide-body local-guide">${guideImage(g.file, { eager: true, name: g.title })}</div>`;
}

function renderGuides() {
  const body = $('#guides-body');
  const list = guides.list;
  $('#guides-refresh').disabled = Boolean(guides.loading);
  renderGuideHeader();
  const localView = guides.local.find(g => g.key === guides.pref.view);
  if (localView || (!list && !guides.loading && guides.local.length)) {
    if (!localView) guides.pref.view = guides.local[0].key;
    renderGuideSeg();
    body.innerHTML = renderLocalGuide(localView || guides.local[0]);
    return;
  }
  if (!list) {
    $('#guide-seg').innerHTML = '';
    body.innerHTML = guides.loading
      ? '<div class="empty">正在从米游社拉取最新攻略…</div>'
      : `<div class="empty">${esc(guides.error || '暂无数据')}</div>`;
    return;
  }
  renderGuideSeg();
  const view = guides.pref.view;
  const section = guideSection(view);
  if (!section) {
    body.innerHTML = '<div class="empty">暂无内容</div>';
    return;
  }
  let id = section.posts[0].id;
  let prefix = '';
  if (view === 'review') {
    const r = renderReviewView(section);
    id = r.id;
    prefix = r.chips;
  }
  const post = guides.posts.get(id);
  if (!post) {
    body.innerHTML = `${prefix}<div class="empty">${view === 'build' ? '正在加载配装表（首次会识别每张图对应的星灵，约 10 秒）…' : '正在加载…'}</div>`;
    loadGuidePost(id)
      .then(() => { if (state.tab === 'guides') renderGuides(); })
      .catch(err => { body.innerHTML = `${prefix}<div class="empty">${esc(err.message || '加载失败')}</div>`; });
    return;
  }
  body.innerHTML = view === 'build'
    ? renderBuildView(post)
    : `${prefix}${view === 'tier' ? tierLagNotice() : ''}${view === 'mow' ? oldPostNotice(post) : ''}${guidePostMeta(post)}<div class="guide-body">${renderGuideOps(post.ops, post.title)}</div>`;
}

function versionLess(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}
function tierLagNotice() {
  const v = guides.list?.version;
  if (!v || !state.liveVersion || !versionLess(v, state.liveVersion)) return '';
  return `<div class="guide-notice">游戏正式服已更新到 ${esc(state.liveVersion)}，泥头车的 ${esc(state.liveVersion)} 节奏榜还没发布，下面是目前最新的 ${esc(v)} 版。发布后点右上角「刷新」即可拉到。</div>`;
}

function oldPostNotice(post) {
  const months = Math.floor((Date.now() - post.date) / (30 * 86400e3));
  if (months < 6) return '';
  return `<div class="guide-notice">这篇是泥头车 ${months} 个月前写的（目前唯一一篇割草专题），核心思路仍可参考，之后出的新装备没收录。</div>`;
}

async function showGuides(force = false) {
  const pending = loadGuides(force);
  renderGuides();
  await pending;
  renderGuides();
}

function stepStar(delta) {
  const post = guides.posts.get(guideSection('build')?.posts[0].id);
  const labels = (post?.builds || []).flatMap(g => g.stars.map((s, i) => s.name || `${g.name || '图'} ${i + 1}`));
  if (!labels.length) return;
  const idx = Math.max(0, labels.indexOf(guides.pref.star));
  guides.pref.star = labels[(idx + delta + labels.length) % labels.length];
  saveGuidePref();
  renderGuides();
}

function findGuideReview(item) {
  return guideSection('review')?.posts.find(p => {
    const name = guideReviewName(p.title);
    return name && (name === item.title || item.title.includes(name));
  });
}

function guideDetailSection(item) {
  const post = findGuideReview(item);
  if (!post) return '';
  return `<div class="section guide-ref"><div class="section-title">泥头车测评</div>
    <button type="button" class="guide-link" data-guide-review="${esc(post.id)}">${esc(post.title)}<span>${fmtDate(post.date)} · 点击在攻略页阅读</span></button></div>`;
}

function switchTab(tab) {
  $(`#tabs [data-tab="${tab}"]`)?.click();
}

function bindGuides() {
  $('#guides-refresh').addEventListener('click', () => showGuides(true));
  $('#guide-seg').addEventListener('click', event => {
    const btn = event.target.closest('[data-gview]');
    if (!btn) return;
    guides.pref.view = btn.dataset.gview;
    saveGuidePref();
    renderGuides();
  });
  $('#guides-body').addEventListener('click', event => {
    const copy = event.target.closest('[data-img-copy]');
    if (copy) return copyGuideImage(copy);
    const star = event.target.closest('[data-star]');
    if (star) {
      guides.pref.star = star.dataset.star;
      saveGuidePref();
      renderGuides();
      return;
    }
    const step = event.target.closest('[data-star-step]');
    if (step) return stepStar(Number(step.dataset.starStep));
    const review = event.target.closest('[data-review]');
    if (review) {
      guides.pref.review = review.dataset.review;
      saveGuidePref();
      renderGuides();
    }
  });
  document.addEventListener('keydown', event => {
    if (state.tab !== 'guides' || guides.pref.view !== 'build' || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('input, textarea, select')) return;
    if (event.key === 'ArrowLeft') stepStar(-1);
    if (event.key === 'ArrowRight') stepStar(1);
  });
  detail.addEventListener('click', event => {
    const link = event.target.closest('[data-guide-review]');
    if (!link) return;
    guides.pref.view = 'review';
    guides.pref.review = link.dataset.guideReview;
    saveGuidePref();
    detail.close();
    switchTab('guides');
    window.scrollTo(0, 0);
  });
  // 后台预取列表，供装备详情匹配测评
  loadGuides();
}

init();
initImageSearch({ getItems: () => state.items, openDetail });
