// 开源攻略知识库加载、分块与检索服务（人机双读：Markdown + YAML Frontmatter）
// 同时支持加载仓库公开攻略（docs/guides/*.md）与社团私有攻略（guild-data/guides/*.md），私有内容优先级更高。

import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config/env.mjs';
import { buildCharTokens, computeFuzzySimilarity, stripConnectors } from './fuzzy-match.mjs';

function fuzzyMatchScore(query, target) {
  const qTok = buildCharTokens(query);
  const tTok = buildCharTokens(target);
  return computeFuzzySimilarity(qTok, tTok);
}

function toPinyin(str) {
  return buildCharTokens(str).map(t => t.py).join('');
}

function normalizeCompact(str) {
  return stripConnectors(str);
}

function stripQuotes(val) {
  const s = String(val || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseInlineArray(raw) {
  const inner = String(raw || '').trim().slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(',').map(item => stripQuotes(item)).filter(Boolean);
}

/**
 * 零依赖解析受控子集 YAML Frontmatter（支持标量、行内数组 [...]、简单数组及 sources 对象列表）。
 */
export function parseFrontmatter(markdown) {
  const text = String(markdown || '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) {
    return { meta: {}, body: text };
  }
  const rawYaml = m[1];
  const body = m[2];
  const meta = {};
  const lines = rawYaml.split(/\r?\n/);

  let currentArrayKey = null;
  let currentObj = null;

  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) continue;

    // 顶层 key: value
    const topMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (topMatch) {
      const [, key, rest] = topMatch;
      const trimmed = rest.trim();
      currentObj = null;
      if (trimmed === '') {
        meta[key] = [];
        currentArrayKey = key;
      } else if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        meta[key] = parseInlineArray(trimmed);
        currentArrayKey = null;
      } else {
        meta[key] = stripQuotes(trimmed);
        currentArrayKey = null;
      }
      continue;
    }

    // 列表项开头：  - key: val 或  - scalar
    const itemMatch = line.match(/^\s{2,}-\s+(.*)$/);
    if (itemMatch && currentArrayKey) {
      const rest = itemMatch[1].trim();
      const kv = rest.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (kv) {
        currentObj = { [kv[1]]: stripQuotes(kv[2]) };
        meta[currentArrayKey].push(currentObj);
      } else {
        currentObj = null;
        meta[currentArrayKey].push(stripQuotes(rest));
      }
      continue;
    }

    // 列表对象续行属性：    key: val
    const subKv = line.match(/^\s{4,}([A-Za-z0-9_-]+):\s*(.*)$/);
    if (subKv && currentObj) {
      const [, k, v] = subKv;
      const trimmed = v.trim();
      currentObj[k] = trimmed.startsWith('[') && trimmed.endsWith(']') ? parseInlineArray(trimmed) : stripQuotes(trimmed);
    }
  }

  return { meta, body };
}

/**
 * 将 Markdown 正文按 ## 与 ### 切分为语义清晰、可检索的知识块。
 */
export function splitMarkdownSections(body, docMeta = {}) {
  const lines = String(body || '').split(/\r?\n/);
  const sections = [];
  let h2 = '';
  let h3 = '';
  let buf = [];

  const flush = () => {
    const content = buf.join('\n').trim();
    if (!content) return;
    const heading = h3 ? (h2 ? `${h2} · ${h3}` : h3) : (h2 || docMeta.title || '概述');
    const level = h3 ? 3 : h2 ? 2 : 1;
    // 跳过纯目录/空分隔块
    if (content.replace(/[-*|\s]/g, '').length < 10) return;
    sections.push({
      id: `${docMeta.id || 'doc'}#${sections.length + 1}`,
      docId: docMeta.id || '',
      docTitle: docMeta.title || '',
      category: docMeta.category || 'general',
      gameVersion: docMeta.gameVersion || '',
      isPrivate: Boolean(docMeta.isPrivate),
      heading,
      h2,
      h3,
      level,
      tags: Array.isArray(docMeta.tags) ? docMeta.tags : [],
      aliases: Array.isArray(docMeta.aliases) ? docMeta.aliases : [],
      sources: Array.isArray(docMeta.sources) ? docMeta.sources : [],
      content,
    });
  };

  for (const line of lines) {
    const m2 = line.match(/^##\s+(.+?)\s*$/);
    if (m2) {
      flush();
      h2 = m2[1].replace(/\s*#+\s*$/, '').trim();
      h3 = '';
      buf = [];
      continue;
    }
    const m3 = line.match(/^###\s+(.+?)\s*$/);
    if (m3) {
      flush();
      h3 = m3[1].replace(/\s*#+\s*$/, '').trim();
      buf = [];
      continue;
    }
    buf.push(line);
  }
  flush();
  return sections;
}

/**
 * 从攻略库中提取所有 Markdown 术语表条目（| 词条 | 含义 | ...）。
 */
function extractGlossaryEntries(docs) {
  const entries = [];
  for (const doc of docs) {
    for (const sec of doc.sections) {
      if (!/黑话|术语|简称/.test(sec.heading) && !/黑话|术语/.test(doc.title)) continue;
      const lines = sec.content.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
        const cells = trimmed.slice(1, -1).split('|').map(c => c.trim());
        if (cells.length < 2) continue;
        if (/^[-:\s]+$/.test(cells[0]) || /^(?:黑话|术语|词条|俗称|称呼)/.test(cells[0])) continue;
        const term = cells[0].replace(/\*\*/g, '').replace(/`/g, '').trim();
        const meaning = cells.slice(1).join('｜').replace(/\*\*/g, '').trim();
        if (!term || !meaning) continue;
        const aliases = term.split(/[、/／()（）,，]/).map(s => s.trim()).filter(Boolean);
        entries.push({
          term,
          aliases,
          meaning,
          docId: doc.id,
          docTitle: doc.title,
          isPrivate: doc.isPrivate,
          sources: doc.sources,
        });
      }
    }
  }
  return entries;
}

/**
 * 将 Markdown 文本清洗为适合 QQ 群阅读的简洁纯文本。
 */
export function markdownToChatText(md, maxChars = 650) {
  let text = String(md || '');
  // 去掉 blockquote 符号与粗体/代码包裹，保留链接文字
  text = text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/^>\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');

  // 将 Markdown 表格转为紧凑的「项：说明」行
  const outLines = [];
  const rawLines = text.split(/\r?\n/);
  let tableHeader = null;
  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      tableHeader = null;
      if (outLines.length && outLines[outLines.length - 1] !== '') outLines.push('');
      continue;
    }
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.slice(1, -1).split('|').map(c => c.trim());
      if (cells.every(c => /^[-:\s]+$/.test(c))) continue;
      if (!tableHeader) {
        tableHeader = cells;
        continue;
      }
      const head = cells[0];
      const rest = cells.slice(1).filter(Boolean).join('｜');
      if (head || rest) outLines.push(`· ${head}${rest ? `：${rest}` : ''}`);
      continue;
    }
    tableHeader = null;
    if (/^[-*]\s+/.test(line)) {
      outLines.push('· ' + line.replace(/^[-*]\s+/, ''));
    } else if (/^#{1,4}\s+/.test(line)) {
      outLines.push('【' + line.replace(/^#{1,4}\s+/, '') + '】');
    } else {
      outLines.push(line);
    }
  }

  let joined = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (joined.length > maxChars) {
    const cut = joined.slice(0, maxChars);
    const lastNl = cut.lastIndexOf('\n');
    joined = (lastNl > maxChars * 0.55 ? cut.slice(0, lastNl) : cut).trimEnd() + '\n……（完整内容见开源仓库 docs/guides/）';
  }
  return joined;
}

function tokenizeQuery(query) {
  const cleaned = String(query || '').trim().toLowerCase();
  if (!cleaned) return [];
  const parts = cleaned.split(/[\s,，、/|+]+/).filter(Boolean);
  const tokens = new Set(parts);
  // 也保留去空格整词用于连续中文短语匹配
  const compact = normalizeCompact(cleaned);
  if (compact && compact.length >= 2) tokens.add(compact);
  return [...tokens];
}

function loadMarkdownDir(dirPath, { isPrivate = false } = {}) {
  if (!dirPath || !fs.existsSync(dirPath)) return [];
  const files = fs.readdirSync(dirPath)
    .filter(f => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .sort();
  const docs = [];
  for (const file of files) {
    const abs = path.join(dirPath, file);
    if (!fs.statSync(abs).isFile()) continue;
    const raw = fs.readFileSync(abs, 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    const id = String(meta.id || path.basename(file, '.md')).trim();
    const title = String(meta.title || id).trim();
    const docMeta = {
      id,
      file,
      filePath: abs,
      title,
      category: String(meta.category || 'general'),
      gameVersion: String(meta.gameVersion || ''),
      updatedAt: String(meta.updatedAt || ''),
      summary: String(meta.summary || ''),
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      aliases: Array.isArray(meta.aliases) ? meta.aliases : [],
      sources: Array.isArray(meta.sources) ? meta.sources : [],
      isPrivate,
    };
    const sections = splitMarkdownSections(body, docMeta);
    docs.push({ ...docMeta, body, sections });
  }
  return docs;
}

export function createKnowledgeService({ root = PROJECT_ROOT, docsDir, guildDataDir } = {}) {
  const publicDir = docsDir || path.join(root, 'docs', 'guides');
  const privateDir = guildDataDir ? path.join(guildDataDir, 'guides') : path.join(root, 'guild-data', 'guides');

  let state = null;

  function load() {
    const publicDocs = loadMarkdownDir(publicDir, { isPrivate: false });
    const privateDocs = loadMarkdownDir(privateDir, { isPrivate: true });

    // 同 id 时私有攻略优先覆盖公开攻略，其余并存且私有排前
    const byId = new Map();
    for (const d of publicDocs) byId.set(d.id, d);
    for (const d of privateDocs) byId.set(d.id, d);
    const docs = [...byId.values()];
    const sections = docs.flatMap(d => d.sections);
    const glossary = extractGlossaryEntries(docs);

    // 汇总全部经过核查的视频攻略（去重）
    const videoMap = new Map();
    for (const doc of docs) {
      for (const s of doc.sources || []) {
        if (String(s.platform || '').toLowerCase() !== 'bilibili' || !s.url) continue;
        if (!videoMap.has(s.url)) {
          videoMap.set(s.url, {
            ...s,
            docId: doc.id,
            docTitle: doc.title,
            category: doc.category,
            tags: [...new Set([...(doc.tags || []), ...(Array.isArray(s.tags) ? s.tags : [])])],
          });
        }
      }
    }
    const videos = [...videoMap.values()];
    state = { docs, sections, glossary, videos };
    return state;
  }

  function ensure() {
    return state || load();
  }

  function reload() {
    return load();
  }

  function listDocs() {
    return ensure().docs;
  }

  function exportChunks() {
    return ensure().sections.map(s => ({
      id: s.id,
      docId: s.docId,
      docTitle: s.docTitle,
      category: s.category,
      heading: s.heading,
      gameVersion: s.gameVersion,
      isPrivate: s.isPrivate,
      tags: s.tags,
      content: s.content,
      sources: s.sources,
    }));
  }

  /**
   * 关键词 + 别名 + 拼音模糊检索攻略章节（社团私有攻略自动加权优先）。
   */
  function search(rawQuery, { limit = 5, category = '' } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return [];
    const { sections } = ensure();
    const qLower = q.toLowerCase();
    const qCompact = normalizeCompact(q);
    const qPy = toPinyin(q);
    const tokens = tokenizeQuery(q);

    const scored = [];
    for (const sec of sections) {
      if (category && sec.category !== category) continue;
      let score = 0;

      const headingLower = sec.heading.toLowerCase();
      const h3Lower = sec.h3.toLowerCase();
      const h2Lower = sec.h2.toLowerCase();
      const docTitleLower = sec.docTitle.toLowerCase();
      const contentLower = sec.content.toLowerCase();

      // 1) 精确小节标题 / 文档别名命中
      if (h3Lower === qLower || h2Lower === qLower || headingLower === qLower) score += 120;
      else if (h3Lower && (h3Lower.includes(qLower) || qLower.includes(h3Lower))) score += 80;
      else if (h2Lower && (h2Lower.includes(qLower) || qLower.includes(h2Lower))) score += 62;
      else if (headingLower.includes(qLower)) score += 55;

      if (sec.aliases.some(a => a.toLowerCase() === qLower)) score += 95;
      else if (sec.aliases.some(a => a.toLowerCase().includes(qLower) || qLower.includes(a.toLowerCase()))) score += 40;

      if (sec.tags.some(t => t.toLowerCase() === qLower)) score += 45;
      if (docTitleLower.includes(qLower)) score += 28;
      if (contentLower.includes(qLower)) score += 32;

      // 2) 分词覆盖得分
      if (tokens.length > 1) {
        let hitTokens = 0;
        for (const tok of tokens) {
          if (headingLower.includes(tok)) {
            score += 24;
            hitTokens++;
          } else if (sec.tags.some(t => t.toLowerCase().includes(tok))) {
            score += 14;
            hitTokens++;
          } else if (contentLower.includes(tok)) {
            score += 10;
            hitTokens++;
          }
        }
        if (hitTokens === tokens.length) score += 25;
      }

      // 3) 拼音模糊兜底（支持错别字/同音字，如「空象」「金扭」「水屏」）
      if (score < 30 && qCompact.length >= 2) {
        const fuzzyHeading = fuzzyMatchScore(q, sec.h3 || sec.h2 || sec.docTitle);
        if (fuzzyHeading >= 0.72) score += Math.round(fuzzyHeading * 42);
        else if (qPy && sec.tags.some(tag => toPinyin(tag) === qPy)) score += 34;
      }

      if (score <= 0) continue;

      // 私有社团攻略在同等匹配下优先返回
      if (sec.isPrivate) score += 25;
      // 尽量倾向具体 ### 小节而非泛泛总览（仅当具体小节正文足够充实）
      if (sec.level === 3 && sec.content.length >= 60) score += 4;

      scored.push({ section: sec, score });
    }

    scored.sort((a, b) => b.score - a.score || b.section.content.length - a.section.content.length);
    return scored.slice(0, limit).map(({ section, score }) => ({ ...section, score }));
  }

  /**
   * 按文档 id 或别名精确获取文档（如 萌新攻略 / 回坑攻略）。
   */
  function findDoc(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return null;
    const { docs } = ensure();
    return (
      docs.find(d => d.id.toLowerCase() === q) ||
      docs.find(d => d.aliases.some(a => a.toLowerCase() === q)) ||
      docs.find(d => d.title.toLowerCase().includes(q)) ||
      null
    );
  }

  /**
   * 查询玩家黑话 / 术语。
   */
  function searchGlossary(rawQuery, { limit = 6 } = {}) {
    const { glossary } = ensure();
    const q = String(rawQuery || '').trim();
    if (!q) return glossary.slice(0, limit);
    const qLower = q.toLowerCase();
    const scored = [];
    for (const item of glossary) {
      let score = 0;
      if (item.aliases.some(a => a.toLowerCase() === qLower) || item.term.toLowerCase() === qLower) {
        score = 100;
      } else if (item.term.toLowerCase().includes(qLower) || item.aliases.some(a => a.toLowerCase().includes(qLower))) {
        score = 70;
      } else if (item.meaning.toLowerCase().includes(qLower)) {
        score = 35;
      } else {
        const fz = Math.max(...item.aliases.map(a => fuzzyMatchScore(q, a)), 0);
        if (fz >= 0.72) score = Math.round(fz * 60);
      }
      if (score > 0) scored.push({ item, score: score + (item.isPrivate ? 20 : 0) });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(x => x.item);
  }

  /**
   * 检索经过核查的 B 站视频攻略目录。
   */
  function searchVideos(rawQuery = '', { limit = 6 } = {}) {
    const { videos } = ensure();
    const q = String(rawQuery || '').trim();
    if (!q) return videos.slice(0, limit);
    const qLower = q.toLowerCase();
    const tokens = tokenizeQuery(q);
    const scored = [];
    for (const v of videos) {
      let score = 0;
      const hay = `${v.title} ${v.author} ${v.note || ''} ${(v.tags || []).join(' ')} ${v.docTitle}`.toLowerCase();
      if (hay.includes(qLower)) score += 60;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 20;
      }
      if (score > 0) scored.push({ v, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(x => x.v);
  }

  function formatMenuReply() {
    const { docs, sections, glossary, videos } = ensure();
    const lines = [
      `【崩坏学园2 开源攻略知识库】（${docs.length} 篇专题 / ${sections.length} 个章节 / ${glossary.length} 条黑话 / ${videos.length} 个精选视频）`,
    ];
    for (const d of docs) {
      const tag = d.isPrivate ? '[社团] ' : '';
      const ver = d.gameVersion ? ` (${d.gameVersion})` : '';
      lines.push(`· ${tag}${d.title}${ver}`);
    }
    lines.push('');
    lines.push('常用查法：');
    lines.push('· 查攻略 <关键词>（如：查攻略 空想系统 / 查攻略 乘区 / 查攻略 金牛 / 查攻略 自动套）');
    lines.push('· 萌新攻略 / 回坑攻略 —— 查起号与回归路线');
    lines.push('· 黑话 <词> —— 查黑话简称（如：黑话 地球仪 / 黑话 彩毛）');
    lines.push('· 视频攻略 [关键词] —— 查 B 站教学视频与 UP 主出处');
    return lines.join('\n');
  }

  function formatSearchReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return formatMenuReply();

    const hits = search(q, { limit: 4 });
    if (hits.length === 0) {
      // 兜底尝试术语表
      const terms = searchGlossary(q, { limit: 3 });
      if (terms.length > 0) return formatGlossaryReply(q);
      return `攻略库暂未查到「${q}」相关内容。\n可发「攻略目录」查看全部专题，或换更短的关键词（如：空想、乘区、水瓶、垃圾屋、割草、黑话）。`;
    }

    const top = hits[0];
    const badge = top.isPrivate ? '[社团攻略] ' : '';
    const ver = top.gameVersion ? ` · v${top.gameVersion}` : '';
    const lines = [`【${badge}${top.docTitle}｜${top.heading}${ver}】`, '', markdownToChatText(top.content, 680)];

    if (hits.length > 1) {
      const related = hits.slice(1).map(h => h.h3 || h.heading).filter(Boolean);
      if (related.length > 0) {
        lines.push('', `相关专题：${related.join('、')}（可发「查攻略 <小节名>」继续查）`);
      }
    }

    // 优先匹配本小节正文直接引用的来源，再回退到文档主要来源（最多展示 2 条）
    const bodyUrls = new Set((top.content.match(/https?:\/\/[^\s)]+/g) || []));
    const matchedRefs = (top.sources || []).filter(r => bodyUrls.has(r.url));
    const refs = (matchedRefs.length > 0 ? matchedRefs : (top.sources || [])).slice(0, 2);
    if (refs.length > 0) {
      const refText = refs
        .map(r => `${r.platform === 'bilibili' ? 'B站' : '米游社'} @${r.author}《${r.title}》`)
        .join('；');
      lines.push(`参考来源：${refText}`);
    }
    return lines.join('\n');
  }

  function formatDocOverviewReply(docQuery) {
    const doc = findDoc(docQuery);
    if (!doc) return formatSearchReply(docQuery);
    const ver = doc.gameVersion ? `（v${doc.gameVersion}）` : '';
    const lines = [`【${doc.isPrivate ? '[社团] ' : ''}${doc.title}${ver}】`];
    if (doc.summary) lines.push(doc.summary);
    const topSections = doc.sections.filter(s => s.level === 2).slice(0, 8);
    if (topSections.length > 0) {
      lines.push('', '本篇包含：');
      for (const s of topSections) {
        lines.push(`· ${s.h2}`);
      }
    }
    const firstUseful = doc.sections[0];
    if (firstUseful) {
      lines.push('', markdownToChatText(firstUseful.content, 420));
    }
    lines.push('', '发送「查攻略 <上方任一小节名>」可看对应细则。');
    return lines.join('\n');
  }

  function formatGlossaryReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    const hits = searchGlossary(q, { limit: q ? 5 : 10 });
    if (hits.length === 0) {
      return `暂未收录黑话「${q}」。可发「黑话」查看常见术语，或发「查攻略 ${q}」全文检索。`;
    }
    const title = q ? `【黑话速查：${q}】` : '【常见黑话速查（部分）】';
    const lines = [title];
    for (const h of hits) {
      lines.push(`· ${h.term}：${h.meaning}`);
    }
    if (!q) lines.push('发「黑话 <词>」查具体简称，如：黑话 地球仪 / 黑话 彩毛');
    return lines.join('\n');
  }

  function formatVideosReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    const hits = searchVideos(q, { limit: 6 });
    if (hits.length === 0) {
      return `暂未收录「${q}」相关的 B 站视频攻略，发「视频攻略」可查看全部已收录视频。`;
    }
    const lines = [q ? `【B站精选视频攻略：${q}】` : '【B站精选视频攻略】'];
    for (const v of hits) {
      const dur = v.duration ? ` (${v.duration})` : '';
      const date = v.publishedAt ? ` · ${v.publishedAt}` : '';
      lines.push(`· 《${v.title}》`);
      lines.push(`  UP主：${v.author}${dur}${date}`);
      lines.push(`  ${v.url}`);
      if (v.note) lines.push(`  看点：${v.note}`);
    }
    lines.push('提示：视频版权归原 UP 主所有，建议跳转 B 站原链接观看支持。');
    return lines.join('\n');
  }

  return {
    reload,
    listDocs,
    exportChunks,
    findDoc,
    search,
    searchGlossary,
    searchVideos,
    formatMenuReply,
    formatSearchReply,
    formatDocOverviewReply,
    formatGlossaryReply,
    formatVideosReply,
  };
}
