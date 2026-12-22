import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(HERE, '..');

let loaded = false;

/**
 * 零依赖加载 .env 与 .env.local，不覆盖外部已显式传入的 process.env。
 */
export function loadEnv({ root = PROJECT_ROOT } = {}) {
  if (loaded) return;
  loaded = true;
  for (const name of ['.env.local', '.env']) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
      const eq = cleaned.indexOf('=');
      if (eq <= 0) continue;
      const key = cleaned.slice(0, eq).trim();
      let value = cleaned.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      } else {
        const commentIdx = value.indexOf(' #');
        if (commentIdx >= 0) value = value.slice(0, commentIdx).trim();
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

function splitList(raw) {
  return String(raw || '')
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

export function getConfig() {
  loadEnv();
  const guildDirRaw = process.env.GUILD_DATA_DIR || './guild-data';
  const guildDataDir = path.resolve(PROJECT_ROOT, guildDirRaw);
  return {
    root: PROJECT_ROOT,
    webHost: process.env.WEB_HOST || '127.0.0.1',
    webPort: Number(process.env.PORT || process.env.WEB_PORT || 4273),
    miyousheAuthorUid: process.env.MIYOUSHE_AUTHOR_UID || '291136257',
    miyousheAuthorName: process.env.MIYOUSHE_AUTHOR_NAME || '攻略组崩崩泥头车',
    miyousheTrashUid: process.env.MIYOUSHE_TRASH_UID || '76011512',
    miyousheTrashName: process.env.MIYOUSHE_TRASH_NAME || '旗鱼Rkmydca',
    miyousheBetaUid: process.env.MIYOUSHE_BETA_UID || '33034129',
    miyousheBetaName: process.env.MIYOUSHE_BETA_NAME || '_红豆_',
    miyousheCookie: process.env.MIYOUSHE_COOKIE || '',
    guildDataDir,
    botAdapter: (process.env.BOT_ADAPTER || 'cli').toLowerCase(),
    botPrefix: process.env.BOT_PREFIX ?? '',
    botAllowedGroups: splitList(process.env.BOT_ALLOWED_GROUPS),
    botAdminUsers: splitList(process.env.BOT_ADMIN_USERS),
    onebotWsUrl: process.env.ONEBOT_WS_URL || 'ws://127.0.0.1:3001',
    onebotAccessToken: process.env.ONEBOT_ACCESS_TOKEN || '',
    botSendDelayMinMs: Number(process.env.BOT_SEND_DELAY_MIN_MS ?? 900),
    botSendDelayMaxMs: Number(process.env.BOT_SEND_DELAY_MAX_MS ?? 1700),
    botGroupMaxPerMin: Number(process.env.BOT_GROUP_MAX_PER_MIN ?? 10),
    webhookHost: process.env.WEBHOOK_HOST || '127.0.0.1',
    webhookPort: Number(process.env.WEBHOOK_PORT || 4290),
    webhookSecret: process.env.WEBHOOK_SECRET || '',
  };
}
