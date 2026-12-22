import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CONSTELLATIONS, normalizeConstellation } from './miyoushe-service.mjs';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function readLocalImagePayload(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  // NTQQ / iOS QQ 对无尺寸头部的 WebP 会显示成空白框；本地若是 .webp 自动转成临时 PNG 再发
  if (ext === '.webp' && process.platform === 'darwin') {
    const tmpPng = path.join(os.tmpdir(), `bh2-guild-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
    try {
      execFileSync('sips', ['-s', 'format', 'png', filePath, '--out', tmpPng], { stdio: 'ignore' });
      const buf = fs.readFileSync(tmpPng);
      return { mime: 'image/png', base64: buf.toString('base64'), localPath: filePath };
    } catch {
      // 转换失败按原文件兜底
    } finally {
      try { fs.rmSync(tmpPng, { force: true }); } catch {}
    }
  }
  const buf = fs.readFileSync(filePath);
  return {
    mime: MIME_BY_EXT[ext] || 'image/png',
    base64: buf.toString('base64'),
    localPath: filePath,
  };
}

export function createGuideService({ store, miyousheService }) {
  function matchCustomCommand(rawText) {
    const key = String(rawText || '').trim().toLowerCase();
    if (!key) return null;
    const hit = store.get().guild.triggerMap.get(key);
    if (!hit) return null;

    if (hit.imageFile) {
      const img = readLocalImagePayload(hit.imageFile);
      if (img) {
        return { text: hit.text || '', images: [img] };
      }
    }
    if (hit.text) {
      return { text: hit.text, images: [] };
    }
    return null;
  }

  async function formatBuildReply(rawQuery, { force = false } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) {
      return {
        text: [
          '【星灵配装一览】',
          CONSTELLATIONS.map(s => `${s}配装`).join('、'),
        ].join('\n'),
        images: [],
      };
    }

    // 检查该星座是否被社团自定义指令覆盖（例如 guild-data 配置了「水瓶配装」或「水瓶」）
    const starName = normalizeConstellation(q);
    for (const candidateKey of [q, `${starName || q}配装`, starName].filter(Boolean)) {
      const custom = matchCustomCommand(candidateKey);
      if (custom) return custom;
    }

    if (starName && miyousheService) {
      try {
        const remote = await miyousheService.getConstellationBuild(starName, { force });
        if (remote) {
          if (remote.images?.length) {
            return { text: '', images: remote.images };
          }
          return { text: `${remote.title}\n${remote.url}`, images: [] };
        }
      } catch {}
    }

    return {
      text: `未找到「${q}」配装，发「配装表」可查看支持的星灵列表。`,
      images: [],
    };
  }

  async function formatMiyousheTopicReply(sectionKey, { force = false } = {}) {
    if (!miyousheService) {
      return { text: '当前未启用米游社攻略源。', images: [] };
    }
    try {
      const topic = await miyousheService.getTopicPost(sectionKey, { force });
      if (!topic) {
        if (sectionKey === 'wish') {
          return { text: '当前暂无有效期内的新祈愿解析帖。', images: [] };
        }
        return { text: '暂未获取到对应攻略图。', images: [] };
      }
      if (topic.images?.length) {
        return { text: '', images: topic.images };
      }
      return { text: `${topic.title}\n${topic.url}`, images: [] };
    } catch (err) {
      return { text: `获取攻略失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
    }
  }

  async function formatReviewReply(keyword = '', { force = false } = {}) {
    if (!miyousheService) {
      return { text: '当前未启用米游社攻略源。', images: [] };
    }
    try {
      const res = await miyousheService.getReviews(keyword, { force });
      if (!res) return { text: '近期暂无新的装备测评帖。', images: [] };
      if (res.mode === 'list') {
        const list = res.posts.map(p => `· ${p.title}`).join('\n');
        return {
          text: `【近期装备测评】\n${list}\n（发「测评 关键词」查看单篇图，如：测评 塞可）`,
          images: [],
        };
      }
      if (res.mode === 'miss') {
        const titles = res.posts.map(p => p.title).join('｜');
        return {
          text: `近期测评中未找到「${res.keyword}」。最近几期：${titles}`,
          images: [],
        };
      }
      if (res.images?.length) {
        return { text: '', images: res.images };
      }
      return { text: `${res.title}\n${res.url}`, images: [] };
    } catch (err) {
      return { text: `获取装备测评失败（${err.message || '网络异常'}）。`, images: [] };
    }
  }

  async function formatBetaReply(rawQuery = '', { force = false } = {}) {
    const q = String(rawQuery || '').trim();
    for (const key of [q ? `查询${q}` : '', q ? `${q}测试服` : '', q ? `${q}先遣服` : '', !q ? '测试服' : '', !q ? '先遣服' : ''].filter(Boolean)) {
      const custom = matchCustomCommand(key);
      if (custom) return custom;
    }

    if (!miyousheService?.getBetaPost) {
      return { text: '当前未启用米游社先遣服攻略源。', images: [] };
    }
    try {
      const res = await miyousheService.getBetaPost(q, { force });
      if (!res || res.mode === 'miss') {
        const vers = res?.availableVersions?.length
          ? `（当前已收录版本：${res.availableVersions.slice(0, 6).join('、')}）`
          : '';
        return {
          text: `暂未查到 ${q || '当期'} 版本的先遣服装备速览图${vers}。`,
          images: [],
        };
      }
      if (res.images?.length) {
        return { text: '', images: res.images };
      }
      return { text: `${res.title}\n${res.url}`, images: [] };
    } catch (err) {
      return { text: `获取先遣服速览失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
    }
  }

  async function formatArtworkReply(kind = 'cg', rawQuery = '', { loginOnly = false, force = false } = {}) {
    const q = String(rawQuery || '').trim();
    const label = kind === 'art' ? '立绘更新' : 'CG';
    if (!q) {
      const custom = matchCustomCommand(kind === 'art' ? '立绘更新' : 'cg');
      if (custom) return custom;
    }

    if (!miyousheService?.getArtworkPost) {
      return { text: `当前未启用米游社${label}源。`, images: [] };
    }
    try {
      const res = await miyousheService.getArtworkPost(kind, q, { force, loginOnly });
      if (!res || res.mode === 'miss') {
        const vers = res?.availableVersions?.length
          ? `（当前已收录版本：${res.availableVersions.slice(0, 6).join('、')}）`
          : '';
        return {
          text: `暂未查到 ${q || '当期'} 的${label}图${vers}。`,
          images: [],
        };
      }
      if (res.images?.length) {
        return { text: '', images: res.images };
      }
      return { text: `${res.title}\n${res.url}`, images: [] };
    } catch (err) {
      return { text: `获取${label}失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
    }
  }

  return {
    matchCustomCommand,
    formatBuildReply,
    formatMiyousheTopicReply,
    formatReviewReply,
    formatBetaReply,
    formatArtworkReply,
  };
}
