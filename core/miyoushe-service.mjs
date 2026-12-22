import path from 'node:path';
import { initGuides, getGuideList, getGuidePost, getGuideImage } from '../guides.mjs';
import { PROJECT_ROOT } from '../config/env.mjs';

export const CONSTELLATIONS = [
  '白羊', '金牛', '双子', '巨蟹', '狮子', '处女',
  '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼',
];

// 当 Linux 等无 swiftc 环境首次拉取新配装帖无法跑 macOS Vision OCR 时，按泥头车固定四体系顺序兜底映射
const DEFAULT_GROUP_STARS = {
  '攻击力体系': ['处女', '金牛', '白羊'],
  '暴击体系': ['射手', '狮子', '双鱼'],
  '载弹体系': ['水瓶', '摩羯', '天蝎'],
  '攻速体系': ['天秤', '巨蟹', '双子'],
};

export function normalizeConstellation(raw) {
  const cleaned = String(raw || '').trim().replace(/座$/, '');
  return CONSTELLATIONS.find(name => cleaned === name || cleaned.includes(name)) || null;
}

export function createMiyousheService({ root = PROJECT_ROOT, cacheDir, fetcher } = {}) {
  const resolvedCacheDir = cacheDir || path.join(root, 'cache', 'guides');
  initGuides(resolvedCacheDir);

  // 允许单测注入 mock fetcher，默认直接复用项目原有 guides.mjs
  const api = fetcher || {
    getGuideList,
    getGuidePost,
    getGuideImage,
  };
  let lastBetaForceAt = 0;

  async function resolveImagePayload(url, size = 'qq') {
    if (!url) return null;
    try {
      const cached = await api.getGuideImage(url, size);
      if (cached?.buf) {
        return {
          url,
          mime: cached.type || 'image/jpeg',
          base64: cached.buf.toString('base64'),
          localPath: cached.file || '',
        };
      }
    } catch {
      // 网络失败时保留原始 URL 兜底
    }
    return { url, mime: 'image/png' };
  }

  function applyGroupFallback(builds = []) {
    return builds.map(group => {
      const fallbackNames = DEFAULT_GROUP_STARS[group.name] || [];
      const allBlank = (group.stars || []).every(s => !s.name);
      if (!allBlank || fallbackNames.length !== (group.stars || []).length) {
        return group;
      }
      return {
        ...group,
        stars: group.stars.map((s, idx) => ({ ...s, name: fallbackNames[idx] || '' })),
      };
    });
  }

  /**
   * 按星座名获取「攻略组崩崩泥头车」最新一期星灵配装表中的对应单图
   */
  async function getConstellationBuild(rawStar, { force = false } = {}) {
    const starName = normalizeConstellation(rawStar);
    if (!starName) return null;

    const list = await api.getGuideList(force);
    const section = (list.sections || []).find(s => s.key === 'build');
    const summary = section?.posts?.[0];
    if (!summary) return null;

    const post = await api.getGuidePost(summary.id, force);
    const groups = applyGroupFallback(post.builds || []);
    for (const group of groups) {
      for (const star of group.stars || []) {
        if (star.name === starName) {
          const img = await resolveImagePayload(star.image, 'qq');
          return {
            star: starName,
            groupName: group.name || '',
            title: post.title,
            author: post.author || list.author,
            url: post.url,
            stale: Boolean(list.stale),
            images: img ? [img] : [],
          };
        }
      }
    }
    return null;
  }

  /**
   * 获取泥头车专题帖（tier=星灵节奏榜, link=使魔link搭配, mow=割草搭配, wish=祈愿解析, build=配装总览）
   */
  async function getTopicPost(sectionKey, { force = false, maxImages = 4 } = {}) {
    const list = await api.getGuideList(force);
    const section = (list.sections || []).find(s => s.key === sectionKey);
    const summary = section?.posts?.[0];
    if (!summary) return null;

    const post = await api.getGuidePost(summary.id, force);
    const imageUrls = (post.images || []).slice(0, maxImages);
    const images = (await Promise.all(imageUrls.map(u => resolveImagePayload(u, 'qq')))).filter(Boolean);
    return {
      key: sectionKey,
      label: section.label,
      title: post.title,
      author: post.author || list.author,
      url: post.url,
      totalImages: (post.images || []).length,
      images,
    };
  }

  /**
   * 查询最新装备测评列表或按关键词匹配单篇测评
   */
  async function getReviews(keyword = '', { force = false } = {}) {
    const list = await api.getGuideList(force);
    const section = (list.sections || []).find(s => s.key === 'review');
    const posts = section?.posts || [];
    if (!posts.length) return null;

    const kw = String(keyword || '').trim().toLowerCase();
    if (!kw) {
      return { mode: 'list', author: list.author, posts: posts.slice(0, 8) };
    }

    const hit = posts.find(p => String(p.title || '').toLowerCase().includes(kw));
    if (!hit) {
      return { mode: 'miss', keyword, author: list.author, posts: posts.slice(0, 6) };
    }

    const post = await api.getGuidePost(hit.id, force);
    const imageUrls = (post.images || []).slice(0, 3);
    const images = (await Promise.all(imageUrls.map(u => resolveImagePayload(u, 'qq')))).filter(Boolean);
    return {
      mode: 'detail',
      title: post.title,
      author: post.author || list.author,
      url: post.url,
      images,
    };
  }

  /**
   * 查询先遣服（测试服）装备更新一图流速览（@_红豆_），支持按版本号（如 13.5 / 13.5Beta1）或留空取最新一期
   */
  async function getBetaPost(rawQuery = '', { force = false, maxImages = 4 } = {}) {
    const q = String(rawQuery || '').trim();
    const verMatch = q.match(/(\d{1,2}\.\d{1,2})/);
    const ver = verMatch ? verMatch[1] : '';
    const stageMatch = q.match(/(?:beta|b)\s*(\d+)/i);
    const betaStage = stageMatch ? stageMatch[1] : '';

    const pickHit = posts => {
      if (!posts.length) return null;
      if (!ver) return posts[0];
      const verRe = new RegExp(`(?:^|[^0-9.])${ver.replace('.', '\\.')}(?![0-9])`);
      let hits = posts.filter(p => verRe.test(String(p.title || '')));
      if (betaStage && hits.length > 0) {
        const stageRe = new RegExp(`beta\\s*${betaStage}(?!\\d)`, 'i');
        const stageHits = hits.filter(p => stageRe.test(String(p.title || '')));
        if (stageHits.length > 0) hits = stageHits;
      }
      return hits[0] || null;
    };

    let list = await api.getGuideList(force);
    let posts = (list.sections || []).find(s => s.key === 'beta')?.posts || [];
    let hit = pickHit(posts);

    // 若查询某个刚发布的新版本号但本地缓存尚未收录，自动限频重拉一次（5 分钟最多 1 次）
    if (!hit && !force && Date.now() - lastBetaForceAt > 5 * 60_000) {
      lastBetaForceAt = Date.now();
      try {
        list = await api.getGuideList(true);
        posts = (list.sections || []).find(s => s.key === 'beta')?.posts || [];
        hit = pickHit(posts);
      } catch {}
    }

    if (!hit) {
      const availableVersions = [
        ...new Set(
          posts
            .map(p => String(p.title || '').match(/(\d{1,2}\.\d{1,2})/)?.[1])
            .filter(Boolean),
        ),
      ];
      return {
        mode: 'miss',
        query: q || '最新',
        availableVersions,
      };
    }

    let post = await api.getGuidePost(hit.id, force);
    if (!force && post?.title && hit.title && post.title !== hit.title) {
      post = await api.getGuidePost(hit.id, true);
    }
    const imageUrls = (post.images || []).slice(0, maxImages);
    const images = (await Promise.all(imageUrls.map(u => resolveImagePayload(u, 'qq')))).filter(Boolean);
    return {
      mode: 'detail',
      title: post.title,
      author: post.author || '_红豆_',
      url: post.url,
      images,
    };
  }

  /**
   * 查询最新登录 CG / 剧情 CG（kind='cg'）或版本立绘更新（kind='art'，来自 @_红豆_）
   * 自动根据帖子 structured_content 中的宽高比区分横版 16:9 CG 与方/竖版角色立绘
   */
  async function getArtworkPost(kind = 'cg', rawQuery = '', { force = false, loginOnly = false, maxImages } = {}) {
    const sectionKey = kind === 'art' ? 'art' : 'cg';
    const q = String(rawQuery || '').trim();
    const verMatch = q.match(/(\d{1,2}\.\d{1,2})/);
    const ver = verMatch ? verMatch[1] : '';
    const wantBetaOnly = /先遣服|测试服|beta/i.test(q);

    const pickHit = posts => {
      if (!posts.length) return null;
      let pool = posts;
      if (wantBetaOnly) {
        const betaPool = pool.filter(p => /先遣服|测试服|beta/i.test(String(p.title || '')));
        if (betaPool.length) pool = betaPool;
      }
      if (!ver) return pool[0] || null;
      const verRe = new RegExp(`(?:^|[^0-9.])${ver.replace('.', '\\.')}(?![0-9])`);
      return pool.find(p => verRe.test(String(p.title || ''))) || null;
    };

    let list = await api.getGuideList(force);
    let posts = (list.sections || []).find(s => s.key === sectionKey)?.posts || [];
    let hit = pickHit(posts);

    if (!hit && !force && Date.now() - lastBetaForceAt > 5 * 60_000) {
      lastBetaForceAt = Date.now();
      try {
        list = await api.getGuideList(true);
        posts = (list.sections || []).find(s => s.key === sectionKey)?.posts || [];
        hit = pickHit(posts);
      } catch {}
    }

    if (!hit) {
      const availableVersions = [
        ...new Set(
          posts
            .map(p => String(p.title || '').match(/(\d{1,2}\.\d{1,2})/)?.[1])
            .filter(Boolean),
        ),
      ];
      return {
        mode: 'miss',
        kind: sectionKey,
        query: q || '最新',
        availableVersions,
      };
    }

    let post = await api.getGuidePost(hit.id, force);
    if (!force && post?.title && hit.title && post.title !== hit.title) {
      post = await api.getGuidePost(hit.id, true);
    }

    const opMetas = [];
    for (const op of post.ops || []) {
      const imgUrl = op?.insert?.image;
      if (!imgUrl) continue;
      opMetas.push({
        url: imgUrl,
        width: Number(op?.attributes?.width) || 0,
        height: Number(op?.attributes?.height) || 0,
      });
    }

    let selectedUrls = [];
    if (sectionKey === 'cg') {
      const landscape = opMetas.filter(m => m.width > 0 && m.height > 0 && m.width / m.height >= 1.35);
      if (landscape.length > 0) {
        if (loginOnly) {
          // 登录 CG 通常为 2048x1152 等高分辨率横图；若有高分横图优先发登录 CG，否则取最新横版 CG
          const hiResLogin = landscape.filter(m => m.width >= 1900);
          const chosen = hiResLogin.length > 0 ? hiResLogin : landscape.slice(0, 1);
          selectedUrls = chosen.slice(0, maxImages || 2).map(m => m.url);
        } else {
          // 按分辨率从高到低保留前 N 张横版 CG（避免单帖十几张剧情图刷屏）
          const sorted = [...landscape].sort((a, b) => b.width * b.height - a.width * a.height);
          selectedUrls = sorted.slice(0, maxImages || 4).map(m => m.url);
        }
      } else {
        selectedUrls = (post.images || []).slice(0, maxImages || (loginOnly ? 1 : 4));
      }
    } else {
      const portraitOrSquare = opMetas.filter(m => !m.width || !m.height || m.width / m.height < 1.35);
      const baseList = portraitOrSquare.length > 0 ? portraitOrSquare.map(m => m.url) : post.images || [];
      selectedUrls = baseList.slice(0, maxImages || 6);
    }

    const images = (await Promise.all(selectedUrls.map(u => resolveImagePayload(u, 'qq')))).filter(Boolean);
    return {
      mode: 'detail',
      kind: sectionKey,
      title: post.title,
      author: post.author || '_红豆_',
      url: post.url,
      totalCount: selectedUrls.length,
      images,
    };
  }

  return {
    getConstellationBuild,
    getTopicPost,
    getReviews,
    getBetaPost,
    getArtworkPost,
  };
}
