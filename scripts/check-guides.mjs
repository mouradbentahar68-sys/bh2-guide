#!/usr/bin/env node
/**
 * 开源攻略库结构、来源署名与版权红线校验门禁：
 * 1. 检查 docs/guides/*.md（除 README.md）均含规范 YAML Frontmatter（id/title/category/gameVersion/updatedAt/sources）
 * 2. 检查每条来源声明均标明 platform、author、title、url、reprintPolicy 与 handling
 * 3. 强拦截违规转载：任何标记为 no-reprint（禁止转载）的来源绝不允许使用 repost/curated-excerpt 等搬运方式
 * 4. 校验可被 core/knowledge-service.mjs 正常加载分块，并输出统计汇总
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKnowledgeService, parseFrontmatter } from '../core/knowledge-service.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUIDES_DIR = path.join(ROOT, 'docs', 'guides');

const VALID_POLICIES = new Set(['allow-attributed', 'no-reprint', 'unspecified']);
const VALID_HANDLINGS = new Set(['curated-summary', 'synthesized-concept', 'link-only']);
const FORBIDDEN_HANDLING_FOR_NO_REPRINT = new Set(['repost', 'verbatim', 'curated-excerpt', 'curated-summary']);

if (!fs.existsSync(GUIDES_DIR)) {
  console.error(`❌ 缺少攻略目录：${GUIDES_DIR}`);
  process.exit(1);
}

const files = fs.readdirSync(GUIDES_DIR).filter(f => f.endsWith('.md')).sort();
const issues = [];
let totalSources = 0;
const policyCounts = { 'allow-attributed': 0, 'no-reprint': 0, unspecified: 0 };
const platformCounts = { miyoushe: 0, bilibili: 0, other: 0 };

for (const file of files) {
  if (file.toLowerCase() === 'readme.md') continue;
  const abs = path.join(GUIDES_DIR, file);
  const raw = fs.readFileSync(abs, 'utf8');
  const { meta, body } = parseFrontmatter(raw);

  for (const reqKey of ['id', 'title', 'category', 'gameVersion', 'updatedAt', 'summary']) {
    if (!meta[reqKey] || String(meta[reqKey]).trim() === '') {
      issues.push(`[${file}] 缺少必需 frontmatter 字段：${reqKey}`);
    }
  }
  if (!body || body.trim().length < 200) {
    issues.push(`[${file}] 正文过短（少于 200 字），攻略库需提供可直接阅读的整合正文而非纯链接列表`);
  }

  const sources = Array.isArray(meta.sources) ? meta.sources : [];
  if (sources.length === 0) {
    issues.push(`[${file}] 缺少 sources 参考来源列表`);
  }
  for (const [idx, s] of sources.entries()) {
    totalSources++;
    const label = `[${file} sources[${idx}]]`;
    for (const k of ['title', 'author', 'platform', 'url', 'reprintPolicy', 'handling']) {
      if (!s[k] || String(s[k]).trim() === '') {
        issues.push(`${label} 缺少字段 ${k}`);
      }
    }
    if (s.url && !/^https?:\/\//.test(s.url)) {
      issues.push(`${label} url 非法：${s.url}`);
    }
    if (s.reprintPolicy && !VALID_POLICIES.has(s.reprintPolicy)) {
      issues.push(`${label} 无效 reprintPolicy：${s.reprintPolicy}`);
    } else if (s.reprintPolicy) {
      policyCounts[s.reprintPolicy]++;
    }
    if (s.handling && !VALID_HANDLINGS.has(s.handling)) {
      issues.push(`${label} 无效 handling：${s.handling}`);
    }
    // 版权红线：禁止转载内容绝不允许按转载方式搬运
    if (s.reprintPolicy === 'no-reprint' && FORBIDDEN_HANDLING_FOR_NO_REPRINT.has(s.handling)) {
      issues.push(`${label} 违反禁止转载红线：${s.title}（reprintPolicy=no-reprint 禁止使用 handling=${s.handling}）`);
    }
    if (s.platform === 'miyoushe') platformCounts.miyoushe++;
    else if (s.platform === 'bilibili') platformCounts.bilibili++;
    else platformCounts.other++;
  }
}

const kb = createKnowledgeService({ root: ROOT, docsDir: GUIDES_DIR, guildDataDir: path.join(ROOT, '__no_private__') });
const docs = kb.listDocs();
const chunks = kb.exportChunks();
const glossary = kb.searchGlossary('', { limit: 200 });
const videos = kb.searchVideos('', { limit: 200 });

if (issues.length > 0) {
  console.error(`❌ 攻略库校验未通过（共 ${issues.length} 处问题）：`);
  for (const msg of issues) console.error(`  - ${msg}`);
  process.exit(1);
}

console.log(
  `✅ 攻略库与版权核查通过：${docs.length} 篇专题 / ${chunks.length} 个检索块 / ${glossary.length} 条黑话 / ${videos.length} 个去重 B 站视频 / ${totalSources} 条来源声明（米游社 ${platformCounts.miyoushe}，B站 ${platformCounts.bilibili}；允许规范转载 ${policyCounts['allow-attributed']}，禁止转载仅外链或消化重写 ${policyCounts['no-reprint']}，未声明谨慎处理 ${policyCounts.unspecified}）。`
);
