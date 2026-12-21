import fs from 'node:fs';
import path from 'node:path';
import { getConfig, PROJECT_ROOT } from '../config/env.mjs';
import { CONSTELLATIONS } from './miyoushe-service.mjs';

function readJsonSafe(file, fallback = null) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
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
        merged[key] = list;
      }
    }
  }
  return merged;
}

/**
 * 加载公共别名配置 + 本地社团自定义指令（guild-data/commands.json 与 guild-data/images/）。
 * 社团自定义指令优先级高于所有内置公共攻略指令（可直接自定义团规、团战作业，或覆盖「垃圾屋」「水瓶配装」等）。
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
      path.join(root, 'public', 'data', 'shops.json'),
      path.join(root, 'guide-studio', 'data', 'equip-aliases.json'),
      path.join(root, 'guide-studio', 'data', 'equipment-profiles.json'),
      guildDataDir,
      path.join(guildDataDir, 'images'),
      path.join(guildDataDir, 'builds'),
    ];
  }

  function loadNow() {
    // 1. 装备别名合并（供「查询装备」支持简称/外号）
    const shops = readJsonSafe(path.join(root, 'public', 'data', 'shops.json'), { aliases: {} });
    const studioAliases = readJsonSafe(path.join(root, 'guide-studio', 'data', 'equip-aliases.json'), { aliases: {} });
    const profilesDoc = readJsonSafe(path.join(root, 'guide-studio', 'data', 'equipment-profiles.json'), { profiles: {} });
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
      guildAliases?.aliases,
    );

    // 2. 社团自定义指令加载（commands.json + images/ 目录零配置同名图）
    const guildMounted = fs.existsSync(guildDataDir) && fs.statSync(guildDataDir).isDirectory();
    const customCommands = [];
    const triggerMap = new Map();

    const registerCommand = cmd => {
      const triggers = (Array.isArray(cmd.triggers) ? cmd.triggers : [cmd.trigger])
        .map(t => String(t || '').trim())
        .filter(Boolean);
      if (!triggers.length) return;

      const imageFile = cmd.image ? path.resolve(guildDataDir, cmd.image) : (cmd._imageFile || '');
      const validImage = imageFile && fs.existsSync(imageFile) ? imageFile : '';
      const text = String(cmd.text || '').trim();
      if (!validImage && !text) return;

      const entry = {
        triggers,
        description: String(cmd.description || '').trim(),
        text,
        imageFile: validImage,
        hidden: Boolean(cmd.hidden),
      };
      customCommands.push(entry);
      for (const trig of triggers) {
        triggerMap.set(trig.toLowerCase(), entry);
      }
    };

    if (guildMounted) {
      const rawCommands = readJsonSafe(path.join(guildDataDir, 'commands.json'), []);
      if (Array.isArray(rawCommands)) {
        for (const item of rawCommands) {
          if (item && typeof item === 'object') registerCommand(item);
        }
      }

      // 扫描 guild-data/images/（及兼容 guild-data/builds/）下的同名图片
      for (const sub of ['images', 'builds']) {
        for (const imgFile of listImageFiles(path.join(guildDataDir, sub))) {
          const stem = path.basename(imgFile, path.extname(imgFile)).trim();
          if (!stem) continue;
          const autoTriggers = [stem];
          if (CONSTELLATIONS.includes(stem)) {
            autoTriggers.push(`${stem}配装`);
          }
          const unregistered = autoTriggers.filter(t => !triggerMap.has(t.toLowerCase()));
          if (unregistered.length > 0) {
            registerCommand({
              triggers: unregistered,
              _imageFile: imgFile,
            });
          }
        }
      }
    }

    lastSignature = computeMtimeSignature(watchedPaths());
    snapshot = {
      loadedAt: Date.now(),
      root,
      guildDataDir,
      aliases,
      guild: {
        mounted: guildMounted,
        commands: customCommands,
        triggerMap,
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
