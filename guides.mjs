// 米游社「攻略组崩崩泥头车」最新攻略：只保留每类最新一期，不做历史归档。
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config/env.mjs';

const run = promisify(execFile);
const OCR_SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools', 'ocr', 'ocr.swift');
const STARS = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'];

const cfg = getConfig();
const AUTHOR_UID = cfg.miyousheAuthorUid;
const AUTHOR_NAME = cfg.miyousheAuthorName;
const TRASH_UID = cfg.miyousheTrashUid;
const TRASH_NAME = cfg.miyousheTrashName;
const BETA_UID = cfg.miyousheBetaUid;
const BETA_NAME = cfg.miyousheBetaName;
const ALLOWED_UIDS = new Set([AUTHOR_UID, TRASH_UID, BETA_UID].filter(Boolean));
const API = 'https://bbs-api.miyoushe.com';
const IMG_HOST = 'upload-bbs.miyoushe.com';
const HEADERS = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.miyoushe.com/' };
const LIST_TTL = 6 * 3600e3;
const POST_TTL = 24 * 3600e3;

// 每个版本都会重发的系列：只取最新一期
const LATEST_ONLY = [
  { key: 'tier', label: '星灵节奏榜', re: /星灵节奏榜/ },
  { key: 'build', label: '星灵配装表', re: /星灵配装表/ },
  { key: 'link', label: '使魔 link 搭配', re: /使魔\s*link/i, search: '使魔link' },
  { key: 'wish', label: '祈愿解析', re: /祈愿/, recent: true }, // 跟活动走，过期就不要
  // 不按版本重发的专题：最近 50 帖里没有就按标题搜作者的帖子
  { key: 'mow', label: '割草搭配', re: /割草/, search: '割草搭配' },
];
const REVIEW_RE = /测评|圣痕/;
const BETA_EQUIP_RE = /(?:先遣服|测试服).*(?:装备|更新|速览|一图流)|beta\d*\s*(?:装备|更新|速览|一图流)/i;
const CG_POST_RE = /(?:^|[^A-Za-z])CG(?:[^A-Za-z]|$)/i;
const ART_POST_RE = /立绘更新/;

let cacheDir;
let listMem = null;

export function initGuides(dir) {
  cacheDir = dir;
}

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  if (body.retcode !== 0) throw new Error(`retcode ${body.retcode} ${body.message}`);
  return body.data;
}

async function readCache(file, ttl) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    return { data: raw, fresh: Date.now() - raw.fetchedAt < ttl };
  } catch {
    return null;
  }
}

async function writeCache(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data));
}

function summary(entry) {
  const p = entry.post;
  return {
    id: p.post_id,
    title: p.subject,
    date: p.created_at * 1000,
    cover: p.cover || p.images?.[0] || '',
    views: Number(entry.stat?.view_num) || 0,
  };
}

function buildList(entries, trashEntry = null, { betaEntries = [], cgEntries = [], artEntries = [] } = {}) {
  const posts = entries
    .filter(e => String(e.post.uid) === AUTHOR_UID)
    .sort((a, b) => b.post.created_at - a.post.created_at);
  // 测评、祈愿不分期：只留当前与上一个版本周期内的（以节奏榜发布时间划分）
  const tiers = posts.filter(e => /星灵节奏榜/.test(e.post.subject));
  const since = tiers[1]?.post.created_at ?? tiers[0]?.post.created_at ?? 0;
  const sections = [];
  for (const cat of LATEST_ONLY) {
    const hit = posts.find(e => cat.re.test(e.post.subject) && (!cat.recent || e.post.created_at >= since));
    if (hit) sections.push({ key: cat.key, label: cat.label, posts: [summary(hit)] });
  }
  if (trashEntry) {
    sections.push({ key: 'trash', label: '垃圾屋推荐表', posts: [summary(trashEntry)] });
  }
  if (betaEntries.length) {
    sections.push({ key: 'beta', label: '先遣服装备速览', posts: betaEntries.map(summary) });
  }
  if (cgEntries.length) {
    sections.push({ key: 'cg', label: '版本CG更新', posts: cgEntries.map(summary) });
  }
  if (artEntries.length) {
    sections.push({ key: 'art', label: '版本立绘更新', posts: artEntries.map(summary) });
  }
  const reviews = posts.filter(e => REVIEW_RE.test(e.post.subject) && e.post.created_at >= since);
  if (reviews.length) sections.push({ key: 'review', label: '装备测评', posts: reviews.map(summary) });
  const version = tiers[0]?.post.subject.match(/(\d+\.\d+)\s*版本/)?.[1] || '';
  return {
    fetchedAt: Date.now(),
    author: AUTHOR_NAME,
    authorUrl: `https://www.miyoushe.com/bh2/accountCenter/postList?id=${AUTHOR_UID}`,
    version,
    reviewSince: since * 1000,
    sections,
  };
}

export async function getGuideList(force = false) {
  const file = path.join(cacheDir, 'list.json');
  const hasRedbeanSections = doc => {
    if (!BETA_UID) return true;
    const keys = new Set((doc?.sections || []).map(s => s.key));
    return keys.has('beta') && keys.has('cg') && keys.has('art');
  };
  if (!force && listMem && Date.now() - listMem.fetchedAt < LIST_TTL && hasRedbeanSections(listMem)) return listMem;
  const cached = force ? null : await readCache(file, LIST_TTL);
  if (cached?.fresh && hasRedbeanSections(cached.data)) return (listMem = cached.data);
  try {
    // 一页 50 帖覆盖一年多，足够找到每类最新一期
    const data = await getJson(`${API}/post/wapi/userPost?uid=${AUTHOR_UID}&size=50`);
    const entries = data.list || [];
    for (const cat of LATEST_ONLY) {
      if (!cat.search || entries.some(e => cat.re.test(e.post.subject))) continue;
      try {
        const q = new URLSearchParams({ gids: '3', keyword: cat.search, size: '20' });
        const found = await getJson(`${API}/post/wapi/searchPosts?${q}`);
        entries.push(...(found.posts || []).filter(e => String(e.post.uid) === AUTHOR_UID && cat.re.test(e.post.subject)));
      } catch (err) {
        console.error('guides search:', err.message);
      }
    }
    let trashEntry = null;
    if (TRASH_UID) {
      try {
        const trashData = await getJson(`${API}/post/wapi/userPost?uid=${TRASH_UID}&size=20`);
        const trashPosts = (trashData.list || [])
          .filter(e => String(e.post.uid) === TRASH_UID && /垃圾屋.*(?:推荐|兑换)/.test(e.post.subject))
          .sort((a, b) => b.post.created_at - a.post.created_at);
        trashEntry = trashPosts[0] || null;
      } catch (err) {
        console.error('guides trash:', err.message);
      }
    }
    let betaEntries = [];
    let cgEntries = [];
    let artEntries = [];
    if (BETA_UID) {
      try {
        const betaData = await getJson(`${API}/post/wapi/userPost?uid=${BETA_UID}&size=45`);
        const own = (betaData.list || [])
          .filter(e => String(e.post.uid) === BETA_UID)
          .sort((a, b) => b.post.created_at - a.post.created_at);
        betaEntries = own.filter(e => BETA_EQUIP_RE.test(e.post.subject));
        cgEntries = own.filter(e => CG_POST_RE.test(e.post.subject));
        artEntries = own.filter(e => ART_POST_RE.test(e.post.subject));
      } catch (err) {
        console.error('guides beta:', err.message);
      }
    }
    listMem = buildList(entries, trashEntry, { betaEntries, cgEntries, artEntries });
    await writeCache(file, listMem);
    return listMem;
  } catch (err) {
    const stale = cached || (await readCache(file, Infinity));
    if (stale) return (listMem = { ...stale.data, stale: true });
    throw err;
  }
}

export async function getGuidePost(id, force = false) {
  if (!/^\d{1,12}$/.test(String(id))) throw Object.assign(new Error('bad id'), { status: 404 });
  const file = path.join(cacheDir, 'posts', `${id}.json`);
  const cached = force ? null : await readCache(file, POST_TTL);
  if (cached?.fresh) return cached.data;
  try {
    const data = await getJson(`${API}/post/wapi/getPostFull?post_id=${id}`);
    const p = data.post.post;
    if (!ALLOWED_UIDS.has(String(p.uid))) throw Object.assign(new Error('not allowed'), { status: 404 });
    const uidStr = String(p.uid);
    const postAuthor =
      uidStr === TRASH_UID ? (data.post.user?.nickname || TRASH_NAME)
      : uidStr === BETA_UID ? (data.post.user?.nickname || BETA_NAME)
      : AUTHOR_NAME;
    let ops = [];
    try {
      ops = JSON.parse(p.structured_content || '[]');
    } catch {}
    const post = {
      fetchedAt: Date.now(),
      id: p.post_id,
      title: p.subject,
      date: p.created_at * 1000,
      url: `https://www.miyoushe.com/bh2/article/${p.post_id}`,
      author: postAuthor,
      ops,
      images: p.images || [],
    };
    if (/星灵配装表/.test(p.subject)) post.builds = await labelBuildPost(ops);
    await writeCache(file, post);
    return post;
  } catch (err) {
    const stale = await readCache(file, Infinity);
    if (stale && !err.status) return stale.data;
    throw err;
  }
}

// 图片代理：只放行米游社图床，转 webp（或 QQ 直发用 jpg）并落盘缓存
function cacheFileForVariant(url, variant) {
  const ext =
    variant === 'image/format,jpg/quality,q_92' ? 'jpg'
    : variant ? 'webp'
    : (path.extname(url.pathname).slice(1).toLowerCase() || 'png').replace('jpeg', 'jpg');
  if (!['webp', 'png', 'jpg', 'gif'].includes(ext)) return null;
  const key = crypto.createHash('sha1').update(url.origin + url.pathname + variant).digest('hex');
  return path.join(cacheDir, 'img', `${key}.${ext}`);
}

async function cacheImage(src, size) {
  let url;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== IMG_HOST) return null;
  // orig：原图；qq：转高画质 jpg（避免 NTQQ/iOS QQ 对 webp 无缩略图导致白框）；其余转 webp 省流量
  const variant =
    size === 'thumb' ? 'image/resize,s_480/format,webp'
    : size === 'orig' ? ''
    : size === 'qq' ? 'image/format,jpg/quality,q_92'
    : 'image/format,webp/quality,q_90';
  const file = cacheFileForVariant(url, variant);
  if (!file) return null;
  try {
    await fs.access(file);
    return file;
  } catch {}

  // 若是 QQ 请求 jpg，且本地已有同 URL 缓存好的原图或 webp，直接本机秒转 jpg，不重新走外网下载
  if (size === 'qq') {
    const localOrig = cacheFileForVariant(url, '');
    const localWebp = cacheFileForVariant(url, 'image/format,webp/quality,q_90');
    for (const candidate of [localOrig, localWebp]) {
      if (!candidate) continue;
      try {
        await fs.access(candidate);
        if (candidate.endsWith('.jpg') || candidate.endsWith('.png')) {
          return candidate;
        }
        if (process.platform === 'darwin') {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', candidate, '--out', file], { timeout: 15000 });
          await fs.access(file);
          return file;
        }
      } catch {}
    }
  }

  let res = await fetch(`${url.origin}${url.pathname}${variant ? `?x-oss-process=${variant}` : ''}`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  // 超长一图流若超过阿里云 OSS 单边像素缩放上限，自动回退下载原图
  if (!res.ok && variant) {
    const origFile = cacheFileForVariant(url, '');
    res = await fetch(`${url.origin}${url.pathname}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const origBuf = Buffer.from(await res.arrayBuffer());
    const targetFile = origFile || file;
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    await fs.writeFile(targetFile, origBuf);
    if (size === 'qq' && process.platform === 'darwin' && !targetFile.endsWith('.jpg')) {
      try {
        await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', targetFile, '--out', file], { timeout: 15000 });
        await fs.access(file);
        return file;
      } catch {}
    }
    return targetFile;
  }
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buf);
  return file;
}

const IMG_TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif' };
export async function getGuideImage(src, size) {
  const file = await cacheImage(src, size);
  if (!file) return null;
  return { buf: await fs.readFile(file), type: IMG_TYPES[path.extname(file).slice(1)], file };
}

// 配装表：每张图是一个星灵，图上标题写着「空想星灵 · 处女」，用系统 OCR 读出来
async function ocrBinary() {
  const bin = path.join(cacheDir, 'bin', 'ocr');
  try {
    await fs.access(bin);
    return bin;
  } catch {}
  await fs.mkdir(path.dirname(bin), { recursive: true });
  await run('swiftc', ['-O', OCR_SRC, '-o', bin], { timeout: 120000 });
  return bin;
}

function matchStars(texts) {
  // 先精确匹配，剩下的按字重合度排除法分配（12 张图各对应一个星灵）
  const names = texts.map(() => '');
  const heads = texts.map(t => (t.match(/星灵[\s·•・.]*(.{0,2})/) || [])[1] || '');
  heads.forEach((h, i) => {
    if (STARS.includes(h) && !names.includes(h)) names[i] = h;
  });
  for (let pass = 0; pass < 2; pass++) {
    heads.forEach((h, i) => {
      if (names[i] || !h) return;
      const left = STARS.filter(s => !names.includes(s));
      const hits = left.filter(s => (pass === 0 ? s[1] === h[1] : s[0] === h[0] || s[1] === h[1]));
      if (hits.length === 1) names[i] = hits[0];
    });
  }
  const left = STARS.filter(s => !names.includes(s));
  const blanks = names.filter(n => !n).length;
  if (blanks === 1 && left.length === 1) names[names.indexOf('')] = left[0];
  return names;
}

async function labelBuildPost(ops) {
  const groups = [];
  let group = null;
  for (const op of ops) {
    const ins = op.insert;
    if (typeof ins === 'string') {
      const m = ins.match(/(\S+体系)\s*[:：]/);
      if (m) groups.push((group = { name: m[1], images: [] }));
    } else if (ins?.image) {
      if (!group) groups.push((group = { name: '', images: [] }));
      group.images.push(ins.image);
    }
  }
  const images = groups.flatMap(g => g.images);
  let names = images.map(() => '');
  try {
    const bin = await ocrBinary();
    const files = await Promise.all(images.map(src => cacheImage(src, 'full')));
    const { stdout } = await run(bin, files.filter(Boolean), { timeout: 120000, maxBuffer: 4e6 });
    const byFile = new Map(stdout.split('\n').filter(Boolean).map(line => line.split('\t')));
    names = matchStars(files.map(f => byFile.get(f) || ''));
  } catch (err) {
    console.error('guides ocr:', err.message);
  }
  let i = 0;
  return groups.map(g => ({
    name: g.name,
    stars: g.images.map(image => ({ name: names[i++] || '', image })),
  }));
}

