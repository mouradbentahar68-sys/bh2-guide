import fs from 'node:fs';
import path from 'node:path';
import { getConfig, PROJECT_ROOT } from '../config/env.mjs';

function readJsonSafe(file, fallback = null) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readTextSafe(file, fallback = '') {
  try {
    if (!fs.existsSync(file)) return fallback;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

function listJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  try {
    return fs.readdirSync(dir)
      .filter(name => name.endsWith('.json') && !name.startsWith('.'))
      .sort()
      .map(name => path.join(dir, name));
  } catch {
    return [];
  }
}

function listImageFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  try {
    return fs.readdirSync(dir)
      .filter(name => /\.(png|jpe?g|webp)$/i.test(name) && !name.startsWith('.'))
      .sort()
      .map(name => path.join(dir, name));
  } catch {
    return [];
  }
}

function computeMtimeSignature(paths) {
  const parts = [];
  for (const target of paths) {
    if (!fs.existsSync(target)) {
      parts.push(`${target}:missing`);
      continue;
    }
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      parts.push(`${target}:dir:${stat.mtimeMs}`);
      for (const entry of fs.readdirSync(target).sort()) {
        if (entry.startsWith('.')) continue;
        const sub = path.join(target, entry);
        const subStat = fs.statSync(sub);
        parts.push(`${sub}:${subStat.mtimeMs}`);
      }
    } else {
      parts.push(`${target}:${stat.mtimeMs}`);
    }
  }
  return parts.join('|');
}

function mergeAliases(...tables) {
  const merged = {};
  for (const table of tables) {
    if (!table || typeof table !== 'object') continue;
    for (const [alias, target] of Object.entries(table)) {
      const key = String(alias || '').trim();
      if (!key) continue;
      const list = (Array.isArray(target) ? target : [target])
        .map(v => String(v || '').trim())
        .filter(Boolean);
      if (list.length) {
        // 后加载的表（例如私有 guild-data）直接覆盖同名别名
        merged[key] = list;
      }
    }
  }
  return merged;
}

/**
 * 创建公共攻略库 + 本地私有 guild-data 合并存储。
 * 优先级保证：同 ID 配装、同名别名、同关键词问答均以 guild-data 优先。
 */
export function createKnowledgeStore(options = {}) {
  const cfg = getConfig();
  const root = options.root ? path.resolve(options.root) : PROJECT_ROOT;
  const guildDataDir = options.guildDataDir
    ? path.resolve(options.guildDataDir)
    : cfg.guildDataDir;

  let snapshot = null;
  let lastSignature = '';

  function watchedPaths() {
    return [
      path.join(root, 'data'),
      path.join(root, 'data', 'builds'),
      path.join(root, 'data', 'mechanics'),
      path.join(root, 'public', 'data', 'shops.json'),
      path.join(root, 'tools', 'poster', 'exchange.json'),
      path.join(root, 'guide-studio', 'data', 'equip-aliases.json'),
      path.join(root, 'guide-studio', 'data', 'equipment-profiles.json'),
      guildDataDir,
      path.join(guildDataDir, 'builds'),
      path.join(guildDataDir, 'war-assignments'),
    ];
  }

  function loadNow() {
    const publicBuildsDir = path.join(root, 'data', 'builds');
    const publicMechanicsDir = path.join(root, 'data', 'mechanics');
    const publicFaqFile = path.join(root, 'data', 'faq.json');

    // 1. 装备别名合并：shops 别名 + guide-studio 俗称 + equipment-profiles 简称 + 公开 aliases + 社团私有 aliases
    const shops = readJsonSafe(path.join(root, 'public', 'data', 'shops.json'), { sources: {}, aliases: {} });
    const exchange = readJsonSafe(path.join(root, 'tools', 'poster', 'exchange.json'), { tiers: [] });
    const studioAliases = readJsonSafe(path.join(root, 'guide-studio', 'data', 'equip-aliases.json'), { aliases: {} });
    const profilesDoc = readJsonSafe(path.join(root, 'guide-studio', 'data', 'equipment-profiles.json'), { profiles: {} });
    const publicExtraAliases = readJsonSafe(path.join(root, 'data', 'aliases.json'), { aliases: {} });
    const guildAliases = readJsonSafe(path.join(guildDataDir, 'aliases.json'), { aliases: {} });

    const profileShortAliases = {};
    for (const entry of Object.values(profilesDoc?.profiles || {})) {
      if (entry?.short && entry?.full && entry.short !== entry.full) {
        if (!profileShortAliases[entry.short]) profileShortAliases[entry.short] = [];
        if (!profileShortAliases[entry.short].includes(entry.full)) {
          profileShortAliases[entry.short].push(entry.full);
        }
      }
    }

    const aliases = mergeAliases(
      profileShortAliases,
      shops?.aliases,
      studioAliases?.aliases,
      publicExtraAliases?.aliases,
      guildAliases?.aliases, // 私有别名最后合并，优先级最高
    );

    // 2. 配装合并：按 id 存储，guild-data/builds 覆盖同 id 的公共配装
    const buildMap = new Map();
    for (const file of listJsonFiles(publicBuildsDir)) {
      const doc = readJsonSafe(file);
      if (doc?.id) {
        buildMap.set(doc.id, { ...doc, _source: 'public', _file: file });
      }
    }

    const guildMounted = fs.existsSync(guildDataDir) && fs.statSync(guildDataDir).isDirectory();
    if (guildMounted) {
      const guildBuildsDir = path.join(guildDataDir, 'builds');
      for (const file of listJsonFiles(guildBuildsDir)) {
        const doc = readJsonSafe(file);
        if (doc?.id) {
          const overridden = buildMap.has(doc.id);
          const imageFile = doc.image ? path.resolve(guildDataDir, doc.image) : '';
          buildMap.set(doc.id, {
            ...doc,
            _source: 'guild',
            _overrodePublic: overridden,
            _file: file,
            _imageFile: imageFile && fs.existsSync(imageFile) ? imageFile : '',
          });
        }
      }
      // 支持直接在 guild-data/builds/ 下丢同名图片（如 水瓶.png、处女.webp）覆盖对应配装图
      for (const imgFile of listImageFiles(guildBuildsDir)) {
        const baseName = path.basename(imgFile, path.extname(imgFile)).trim();
        if (!baseName) continue;
        const existing = [...buildMap.values()].find(
          b => b._source === 'guild' && (b.id === baseName || b.title === baseName || (b.keywords || []).includes(baseName))
        );
        if (existing) {
          existing._imageFile = existing._imageFile || imgFile;
        } else {
          const id = `guild-img-${baseName}`;
          buildMap.set(id, {
            id,
            title: `${baseName}（社团配装图）`,
            keywords: [baseName],
            _source: 'guild',
            _file: imgFile,
            _imageFile: imgFile,
          });
        }
      }
    }

    // 排序：社团私有配装排在前面，便于关键词与下位替代检索优先命中社团版本
    const builds = [...buildMap.values()].sort((a, b) => {
      if (a._source === b._source) return 0;
      return a._source === 'guild' ? -1 : 1;
    });

    // 3. 机制词条合并：guild-data/mechanics 同 id 覆盖公共机制
    const topicMap = new Map();
    for (const file of listJsonFiles(publicMechanicsDir)) {
      const doc = readJsonSafe(file);
      for (const topic of doc?.topics || []) {
        if (topic?.id) topicMap.set(topic.id, { ...topic, _source: 'public' });
      }
    }
    if (guildMounted) {
      for (const file of listJsonFiles(path.join(guildDataDir, 'mechanics'))) {
        const doc = readJsonSafe(file);
        for (const topic of doc?.topics || []) {
          if (topic?.id) topicMap.set(topic.id, { ...topic, _source: 'guild' });
        }
      }
    }
    const mechanics = [...topicMap.values()];

    // 4. 问答库合并：社团 qa.json 排在最前，优先于公共 faq.json
    const publicFaq = (readJsonSafe(publicFaqFile, []) || []).map(item => ({ ...item, _source: 'public' }));
    const guildQa = guildMounted
      ? (readJsonSafe(path.join(guildDataDir, 'qa.json'), []) || []).map(item => ({ ...item, _source: 'guild' }))
      : [];
    const qa = [...guildQa, ...publicFaq];

    // 5. 社团专属团规、元信息与团战作业
    const guildMeta = guildMounted ? readJsonSafe(path.join(guildDataDir, 'guild.json'), {}) : null;
    const guildRules = guildMounted ? readTextSafe(path.join(guildDataDir, 'rules.md'), '').trim() : '';
    const warAssignments = {};
    if (guildMounted) {
      for (const file of listJsonFiles(path.join(guildDataDir, 'war-assignments'))) {
        const key = path.basename(file, '.json');
        const doc = readJsonSafe(file);
        if (doc) warAssignments[key] = doc;
      }
    }

    lastSignature = computeMtimeSignature(watchedPaths());
    snapshot = {
      loadedAt: Date.now(),
      root,
      guildDataDir,
      aliases,
      builds,
      mechanics,
      qa,
      shops,
      exchange,
      profiles: profilesDoc?.profiles || {},
      guild: {
        mounted: guildMounted,
        meta: guildMeta || {},
        rules: guildRules,
        warAssignments,
      },
    };
    return snapshot;
  }

  function get() {
    const sig = computeMtimeSignature(watchedPaths());
    if (!snapshot || sig !== lastSignature) {
      return loadNow();
    }
    return snapshot;
  }

  function reload() {
    return loadNow();
  }

  return { get, reload, root, guildDataDir };
}
