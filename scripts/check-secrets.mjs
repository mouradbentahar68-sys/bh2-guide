#!/usr/bin/env node
/**
 * 提交 / 推送前隐私与敏感信息扫描门禁：
 * 1. 检查 git 追踪/暂存列表（若已初始化 git）绝不能包含 .env、guild-data/、.qoder.site、inventory.json 等私有文件
 * 2. 检查所有将被纳入仓库的文本文件，拦截 API Key、邀请码、个人本机路径、Tailscale IP、大体积单文件（>5MB）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 单文件超过 5MB 直接告警拦截

const FORBIDDEN_PATHS = [
  /^\.env(?!\.example$)(?:\.|$)/,
  /^guild-data(\/|$)/,
  /^cache(\/|$)/,
  /^guide-studio\/dev\/\.data(\/|$)/,
  /\.qoder\.site$/,
  /^public\/data\/inventory\.json$/,
  /^public\/data\/profile\.json$/,
  /^public\/data\/merged\.json$/,
  /^public\/icons\/equips\//,
  /mascot-deer/i,
  /deer-club/i,
];

const SECRET_PATTERNS = [
  { name: '硬编码邀请码', re: /GUIDE-[0-9A-F]{4}-[0-9A-F]{4}/i },
  { name: 'OpenAI / 通用 sk- 密钥', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub Token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'Google API Key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'JWT Auth Token', re: /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/ },
  { name: '个人绝对路径 (/Users/...)', re: /\/Users\/[A-Za-z0-9._-]+\// },
  { name: 'Tailscale 内网 IP (100.x.x.x)', re: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/ },
  { name: '旧个人署名残留', re: /睡不饱的Neri酱/ },
];

const TEXT_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.json', '.md', '.html', '.css',
  '.py', '.swift', '.sql', '.txt', '.sh', '.command', '.yml', '.yaml', '.example',
]);

function getCandidateFiles() {
  const gitDir = path.join(ROOT, '.git');
  if (fs.existsSync(gitDir)) {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return out.split('\n').map(s => s.trim()).filter(Boolean);
  }

  // 未初始化 git 时的兜底遍历（跳过常见忽略目录）
  const results = [];
  const skipDirs = new Set(['.git', 'node_modules', 'guild-data', 'cache', '.claude']);
  function walk(relDir) {
    const absDir = path.join(ROOT, relDir);
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name) || rel === 'guide-studio/dev/.data') continue;
        walk(rel);
      } else if (entry.isFile()) {
        results.push(rel);
      }
    }
  }
  walk('');
  return results;
}

const files = getCandidateFiles();
const issues = [];

for (const rel of files) {
  for (const pat of FORBIDDEN_PATHS) {
    if (pat.test(rel)) {
      issues.push(`[禁止入库路径] ${rel}`);
    }
  }

  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) continue;
  const stat = fs.statSync(abs);
  if (!stat.isFile()) continue;

  if (stat.size > MAX_FILE_BYTES) {
    issues.push(`[超大文件 >5MB] ${rel} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
    continue;
  }

  const ext = path.extname(rel).toLowerCase();
  const isCheckSelf = rel === 'scripts/check-secrets.mjs';
  if (isCheckSelf) continue;

  if (TEXT_EXTS.has(ext) || path.basename(rel).startsWith('.env')) {
    const content = fs.readFileSync(abs, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const { name, re } of SECRET_PATTERNS) {
        const m = lines[i].match(re);
        if (m) {
          issues.push(`[疑似敏感信息: ${name}] ${rel}:${i + 1} -> ${m[0]}`);
        }
      }
    }
  }
}

if (issues.length > 0) {
  console.error(`❌ 安全检查未通过（共发现 ${issues.length} 处问题）：`);
  for (const item of issues) {
    console.error(`  - ${item}`);
  }
  process.exit(1);
} else {
  console.log(`✅ 安全与脱敏检查通过（共扫描 ${files.length} 个候选入库文件，无敏感信息、无私有 guild-data、无超大文件）。`);
}
