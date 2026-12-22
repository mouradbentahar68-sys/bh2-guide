import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readLocalImagePayload } from './guide-service.mjs';

const RESERVED_TRIGGERS = new Set([
  '群指令',
  '刷新攻略',
  '重载攻略',
  '自定义列表',
  '回复列表',
  '关键词列表',
  '查询自己',
  '查询社团',
  '团战统计',
  '团本统计',
  '团战明细',
  '团本明细',
  '解绑',
  '解绑账号',
  '禁言我',
  '启用禁言',
  '禁用禁言',
  '启用抽签',
  '禁用抽签',
  '开启嘴臭',
  '关闭嘴臭',
  '启用嘴臭',
  '禁用嘴臭',
  '开启舔人',
  '关闭舔人',
  '启用舔人',
  '禁用舔人',
  '群通知设置',
  '查看迎新',
  '关闭入群欢迎',
  '关闭入群提醒',
  '关闭退群信息',
  '关闭退群提醒',
  '关闭踢人信息',
  '关闭踢人提醒',
  '测试入群欢迎',
  '测试退群信息',
  '测试踢人信息',
  '识图',
  '以图搜图',
  '以图搜装备',
]);

function detectImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return '';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return '.gif';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return '';
}

function convertWebpBufferToPng(webpBuf) {
  if (process.platform !== 'darwin') return null;
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tmpIn = path.join(os.tmpdir(), `bh2-in-${stamp}.webp`);
  const tmpOut = path.join(os.tmpdir(), `bh2-out-${stamp}.png`);
  try {
    fs.writeFileSync(tmpIn, webpBuf);
    execFileSync('sips', ['-s', 'format', 'png', tmpIn, '--out', tmpOut], { stdio: 'ignore' });
    return fs.readFileSync(tmpOut);
  } catch {
    return null;
  } finally {
    try { fs.rmSync(tmpIn, { force: true }); } catch {}
    try { fs.rmSync(tmpOut, { force: true }); } catch {}
  }
}

/**
 * 解析群内自定义训练与删除指令（兼容「有人发A你回B」「有人发关键词A你回B」「不再回复A」「不再回复关键词A」）。
 */
export function parseRuleCommand(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  if (/^(?:自定义列表|回复列表|关键词列表)$/i.test(text)) {
    return { action: 'list' };
  }

  const delKw = text.match(/^不再回复关键词\s*([\s\S]+)$/);
  if (delKw) {
    return {
      action: 'delete',
      matchType: 'keyword',
      trigger: delKw[1].trim(),
      fallbackKeyword: false,
    };
  }

  const delExact = text.match(/^不再回复\s*([\s\S]+)$/);
  if (delExact) {
    return {
      action: 'delete',
      matchType: 'exact',
      trigger: delExact[1].trim(),
      fallbackKeyword: true,
    };
  }

  if (text.startsWith('有人发')) {
    const isKeyword = text.startsWith('有人发关键词');
    const prefixLen = isKeyword ? '有人发关键词'.length : '有人发'.length;
    const rest = text.slice(prefixLen);
    const splitIdx = rest.indexOf('你回');
    if (splitIdx === -1) return null;

    const trigger = rest.slice(0, splitIdx).trim();
    const replyText = rest.slice(splitIdx + '你回'.length).trim();
    return {
      action: 'upsert',
      matchType: isKeyword ? 'keyword' : 'exact',
      trigger,
      replyText,
    };
  }

  return null;
}

export function isAdminCandidateText(rawText) {
  const t = String(rawText || '').trim().replace(/^[/#]/, '').trim();
  if (!t) return false;
  if (/^(?:刷新攻略|重载攻略)$/i.test(t)) return true;
  if (/^(?:代绑|添加团员|导入团员|移除团员|设置(?:入群欢迎|入群提醒|欢迎词|退群信息|退群提醒|退群词|踢人信息|踢人提醒|踢人词)|关闭(?:入群欢迎|入群提醒|退群信息|退群提醒|踢人信息|踢人提醒|嘴臭|舔人)|开启(?:嘴臭|舔人)|打开(?:嘴臭|舔人)|测试(?:入群欢迎|退群信息|踢人信息)|启用(?:禁言|抽签|嘴臭|舔人)|禁用(?:禁言|抽签|嘴臭|舔人)|禁言(?!我)|闭嘴|解禁|roll\s)/i.test(t)) return true;
  const cmd = parseRuleCommand(t);
  return Boolean(cmd && (cmd.action === 'upsert' || cmd.action === 'delete'));
}

function rewriteProxyOriginIfNeeded(rawUrl, onebotHttpOrigin) {
  if (!rawUrl || !onebotHttpOrigin) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if ((parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && parsed.pathname.startsWith('/file/')) {
      const target = new URL(onebotHttpOrigin);
      parsed.protocol = target.protocol;
      parsed.host = target.host;
      return parsed.toString();
    }
  } catch {}
  return rawUrl;
}

function toOnebotHttpOrigin(onebotWsUrl) {
  if (!onebotWsUrl) return '';
  try {
    const u = new URL(onebotWsUrl);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    return u.origin;
  } catch {
    return '';
  }
}

export async function downloadIncomingImageBuffer(
  desc,
  { onebotWsUrl = '', onebotHttpOrigin = '', imageFetcher = null } = {},
) {
  if (!desc) return null;
  if (desc.base64) {
    return Buffer.from(String(desc.base64).replace(/^base64:\/\//, ''), 'base64');
  }
  const fileField = String(desc.file || '');
  if (fileField.startsWith('base64://')) {
    return Buffer.from(fileField.slice('base64://'.length), 'base64');
  }
  const resolvedOrigin = onebotHttpOrigin || toOnebotHttpOrigin(onebotWsUrl);
  const candidateUrl = rewriteProxyOriginIfNeeded(
    String(desc.url || (fileField.startsWith('http') ? fileField : '')),
    resolvedOrigin,
  );
  if (candidateUrl && /^https?:\/\//i.test(candidateUrl)) {
    if (imageFetcher) {
      return imageFetcher(candidateUrl);
    }
    const res = await fetch(candidateUrl, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }
  if (fileField.startsWith('file://')) {
    const local = new URL(fileField);
    if (fs.existsSync(local)) return fs.readFileSync(local);
  }
  if (fileField && path.isAbsolute(fileField) && fs.existsSync(fileField)) {
    return fs.readFileSync(fileField);
  }
  return null;
}

export function createCustomRuleStore({
  guildDataDir,
  onebotWsUrl = '',
  imageFetcher = null,
} = {}) {
  const rulesFile = path.join(guildDataDir, 'chat-rules.json');
  const mediaDir = path.join(guildDataDir, 'rules-images');
  const onebotHttpOrigin = toOnebotHttpOrigin(onebotWsUrl);

  let cache = { mtimeMs: -1, rules: [] };

  function loadRules() {
    if (!fs.existsSync(rulesFile)) {
      cache = { mtimeMs: -1, rules: [] };
      return cache.rules;
    }
    try {
      const stat = fs.statSync(rulesFile);
      if (cache.mtimeMs === stat.mtimeMs) {
        return cache.rules;
      }
      const doc = JSON.parse(fs.readFileSync(rulesFile, 'utf8'));
      const rules = Array.isArray(doc?.rules) ? doc.rules : [];
      cache = { mtimeMs: stat.mtimeMs, rules };
      return rules;
    } catch {
      return cache.rules;
    }
  }

  function saveRules(rules) {
    fs.mkdirSync(guildDataDir, { recursive: true });
    const tmp = `${rulesFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, rules }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, rulesFile);
    const stat = fs.statSync(rulesFile);
    cache = { mtimeMs: stat.mtimeMs, rules };
    pruneOrphanImages(rules);
  }

  function pruneOrphanImages(rules) {
    if (!fs.existsSync(mediaDir)) return;
    const referenced = new Set();
    for (const r of rules) {
      for (const rel of r.images || []) {
        referenced.add(path.basename(rel));
      }
    }
    try {
      for (const name of fs.readdirSync(mediaDir)) {
        if (name.startsWith('.')) continue;
        if (!referenced.has(name)) {
          try { fs.rmSync(path.join(mediaDir, name), { force: true }); } catch {}
        }
      }
    } catch {}
  }

  function downloadOneImage(desc) {
    return downloadIncomingImageBuffer(desc, { onebotHttpOrigin, imageFetcher });
  }

  async function persistImages(incomingImages = []) {
    if (!Array.isArray(incomingImages) || incomingImages.length === 0) return [];
    const saved = [];
    fs.mkdirSync(mediaDir, { recursive: true });

    for (const desc of incomingImages.slice(0, 6)) {
      let buf = await downloadOneImage(desc);
      if (!buf || buf.length === 0) continue;
      let ext = detectImageExt(buf);
      if (!ext) {
        throw new Error('收到的文件不是受支持的图片格式（PNG/JPG/GIF/WebP）');
      }
      if (ext === '.webp') {
        const pngBuf = convertWebpBufferToPng(buf);
        if (pngBuf) {
          buf = pngBuf;
          ext = '.png';
        }
      }
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
      const fileName = `${hash}${ext}`;
      const absPath = path.join(mediaDir, fileName);
      if (!fs.existsSync(absPath)) {
        fs.writeFileSync(absPath, buf);
      }
      const relPath = path.posix.join('rules-images', fileName);
      if (!saved.includes(relPath)) {
        saved.push(relPath);
      }
    }
    return saved;
  }

  function scopeOf(groupId) {
    return groupId ? String(groupId) : 'default';
  }

  function hydrateReply(rule) {
    const images = [];
    for (const rel of rule.images || []) {
      const abs = path.resolve(guildDataDir, rel);
      const payload = readLocalImagePayload(abs);
      if (payload) images.push(payload);
    }
    if (images.length === 0 && !rule.text) return null;
    return {
      text: rule.text || '',
      images,
    };
  }

  async function upsertRule({ groupId, matchType, trigger, replyText, incomingImages = [], userId = '' }) {
    const cleanTrigger = String(trigger || '').trim();
    if (!cleanTrigger) {
      const sample = matchType === 'keyword'
        ? '有人发关键词团战作业你回[附图或文字]'
        : '有人发垃圾屋你回[附图或文字]';
      return { ok: false, message: `触发词不能为空，用法：${sample}` };
    }
    if (cleanTrigger.length > 60) {
      return { ok: false, message: '触发词长度不能超过 60 个字符。' };
    }
    if (RESERVED_TRIGGERS.has(cleanTrigger.toLowerCase()) || /^(?:查询装备|装备查询)/.test(cleanTrigger)) {
      return { ok: false, message: `「${cleanTrigger}」为内置保留指令，不能覆盖。` };
    }

    let savedImages = [];
    if (incomingImages?.length) {
      try {
        savedImages = await persistImages(incomingImages);
      } catch (err) {
        return { ok: false, message: `保存附图失败（${err.message || '下载异常'}），请重试。` };
      }
    }

    const cleanText = String(replyText || '').trim();
    if (!cleanText && savedImages.length === 0) {
      return {
        ok: false,
        message: '回复内容不能为空，请在「你回」后输入文字或在同一条消息中附上图片。',
      };
    }

    const scope = scopeOf(groupId);
    const rules = [...loadRules()];
    const lower = cleanTrigger.toLowerCase();
    const existingIdx = rules.findIndex(
      r => r.scope === scope && r.matchType === matchType && r.trigger.toLowerCase() === lower,
    );

    const entry = {
      scope,
      matchType,
      trigger: cleanTrigger,
      text: cleanText,
      images: savedImages,
      updatedBy: String(userId || ''),
      updatedAt: Date.now(),
    };

    const isUpdate = existingIdx >= 0;
    if (isUpdate) {
      rules[existingIdx] = entry;
    } else {
      rules.push(entry);
    }
    saveRules(rules);

    const kindLabel = matchType === 'keyword' ? '关键词' : '精确';
    const contentDesc = savedImages.length > 0 && cleanText
      ? `图文（${savedImages.length} 张图）`
      : savedImages.length > 0
        ? `图片（${savedImages.length} 张）`
        : `「${cleanText.length > 24 ? cleanText.slice(0, 24) + '…' : cleanText}」`;

    return {
      ok: true,
      isUpdate,
      entry,
      message: `已${isUpdate ? '更新' : '添加'}${kindLabel}回复：「${cleanTrigger}」→ ${contentDesc}`,
    };
  }

  function hasMatchingRule({ groupId, matchType, trigger, fallbackKeyword = false }) {
    const cleanTrigger = String(trigger || '').trim().toLowerCase();
    if (!cleanTrigger) return false;
    const scope = scopeOf(groupId);
    const rules = loadRules();
    if (rules.some(r => r.scope === scope && r.matchType === matchType && r.trigger.toLowerCase() === cleanTrigger)) {
      return true;
    }
    if (fallbackKeyword) {
      return rules.some(r => r.scope === scope && r.matchType === 'keyword' && r.trigger.toLowerCase() === cleanTrigger);
    }
    return false;
  }

  function deleteRule({ groupId, matchType, trigger, fallbackKeyword = false }) {
    const cleanTrigger = String(trigger || '').trim();
    if (!cleanTrigger) {
      return { ok: false, message: '请指定要删除的触发词，例如：不再回复关键词团战作业' };
    }
    const scope = scopeOf(groupId);
    const lower = cleanTrigger.toLowerCase();
    const rules = [...loadRules()];

    let idx = rules.findIndex(
      r => r.scope === scope && r.matchType === matchType && r.trigger.toLowerCase() === lower,
    );
    let removedType = matchType;
    if (idx === -1 && fallbackKeyword) {
      idx = rules.findIndex(
        r => r.scope === scope && r.matchType === 'keyword' && r.trigger.toLowerCase() === lower,
      );
      removedType = 'keyword';
    }

    if (idx === -1) {
      return { ok: false, message: `未找到「${cleanTrigger}」的自定义回复。` };
    }

    const [removed] = rules.splice(idx, 1);
    saveRules(rules);
    const kindLabel = removedType === 'keyword' ? '关键词' : '精确';
    return {
      ok: true,
      removed,
      message: `已删除${kindLabel}回复：「${removed.trigger}」`,
    };
  }

  function listRules(groupId) {
    const scope = scopeOf(groupId);
    return loadRules().filter(r => r.scope === scope || (scope !== 'default' && r.scope === 'default'));
  }

  function matchExact(groupId, rawText) {
    const q = String(rawText || '').trim().toLowerCase();
    if (!q) return null;
    const scope = scopeOf(groupId);
    const rules = loadRules();
    const hit =
      rules.find(r => r.scope === scope && r.matchType === 'exact' && r.trigger.toLowerCase() === q) ||
      (scope !== 'default'
        ? rules.find(r => r.scope === 'default' && r.matchType === 'exact' && r.trigger.toLowerCase() === q)
        : null);
    return hit ? hydrateReply(hit) : null;
  }

  function matchKeyword(groupId, rawText) {
    const q = String(rawText || '').trim().toLowerCase();
    if (!q) return null;
    const scope = scopeOf(groupId);
    const candidates = loadRules().filter(
      r =>
        (r.scope === scope || (scope !== 'default' && r.scope === 'default')) &&
        r.matchType === 'keyword' &&
        q.includes(r.trigger.toLowerCase()),
    );
    if (candidates.length === 0) return null;

    // 当前群规则优先于 default；同作用域内最长关键词优先，其次最新更新优先
    candidates.sort((a, b) => {
      const aLocal = a.scope === scope ? 1 : 0;
      const bLocal = b.scope === scope ? 1 : 0;
      if (aLocal !== bLocal) return bLocal - aLocal;
      if (b.trigger.length !== a.trigger.length) return b.trigger.length - a.trigger.length;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    for (const cand of candidates) {
      const reply = hydrateReply(cand);
      if (reply) return reply;
    }
    return null;
  }

  function reload() {
    cache = { mtimeMs: -1, rules: [] };
    return loadRules();
  }

  return {
    upsertRule,
    hasMatchingRule,
    deleteRule,
    listRules,
    matchExact,
    matchKeyword,
    reload,
  };
}
