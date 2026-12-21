import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';
import { CONSTELLATIONS, normalizeConstellation } from './miyoushe-service.mjs';

function matchesKeyword(queryNorm, candidates = []) {
  for (const raw of candidates) {
    const c = normalizeEquipName(raw);
    if (!c) continue;
    if (c === queryNorm || c.includes(queryNorm) || queryNorm.includes(c)) return true;
  }
  return false;
}

function sourceBadge(source) {
  return source === 'guild' ? '[社团私有]' : '[公共攻略]';
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function readLocalImagePayload(filePath) {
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
      // 转换失败则按原文件兜底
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

export function createGuideService({ store, equipService, miyousheService }) {
  function findBuilds(rawQuery, { source } = {}) {
    const data = store.get();
    const pool = source ? data.builds.filter(b => b._source === source) : data.builds;
    const q = normalizeEquipName(rawQuery);
    if (!q) return pool;
    return pool.filter(b =>
      matchesKeyword(q, [b.id, b.title, ...(b.keywords || [])])
    );
  }

  function formatStructuredBuild(build) {
    const lines = [];
    lines.push(`【${build.title}】${build.version ? `(${build.version}) ` : ''}${sourceBadge(build._source)}`);
    if (build.summary) lines.push(build.summary);

    if (build.core?.items?.length) {
      const coreNames = build.core.items
        .map(i => `${i.name}${i.short ? `(${i.short})` : ''}`)
        .join(' + ');
      lines.push(`▶ 核心：${coreNames}`);
      if (build.core.note) lines.push(`  注：${build.core.note}`);
    }

    for (const row of build.slots || []) {
      if (row?.slot && Array.isArray(row.items) && row.items.length) {
        lines.push(`· ${row.slot}：${row.items.join(' / ')}`);
      }
    }

    if (build.loadout) {
      const parts = [];
      if (build.loadout.active?.length) parts.push(`主动[${build.loadout.active.join('、')}]`);
      if (build.loadout.passive?.length) parts.push(`被动[${build.loadout.passive.join('、')}]`);
      if (build.loadout.link?.length) parts.push(`Link[${build.loadout.link.join('、')}]`);
      if (parts.length) lines.push(`▶ 技能&Link：${parts.join('｜')}`);
      if (build.loadout.note) lines.push(`  ${build.loadout.note}`);
    }

    if (build.notes?.length) {
      lines.push('▶ 注意事项：');
      for (const note of build.notes.slice(0, 5)) {
        lines.push(`  - ${note}`);
      }
    }

    if (build.alternatives?.length) {
      const examples = build.alternatives
        .slice(0, 3)
        .map(a => `${a.aliases?.[0] || a.target}替代`)
        .join('、');
      lines.push(`💡 缺限定可发：${examples}`);
    }

    if (build._imageFile) {
      const img = readLocalImagePayload(build._imageFile);
      if (img) {
        // 有配装图时只发纯图，不附带多余文字
        return { text: '', images: [img] };
      }
    }
    return { text: lines.join('\n'), images: [] };
  }

  async function formatBuildReply(rawQuery, { force = false } = {}) {
    const data = store.get();
    const q = String(rawQuery || '').trim();
    if (!q) {
      const lines = [
        '【可查配装一览】',
        `· 十二星灵：${CONSTELLATIONS.map(s => `${s}配装`).join('、')}`,
      ];
      const guildBuilds = data.builds.filter(b => b._source === 'guild');
      if (guildBuilds.length) {
        const names = guildBuilds.map(b => `${b.keywords?.[0] || b.title}配装 [社团私有]`).join('、');
        lines.push(`· 本社团特调配装（优先覆盖公开图）：${names}`);
      }
      lines.push('· 其他专题：节奏榜、使魔link、割草搭配、祈愿解析、垃圾屋、万神屋');
      return { text: lines.join('\n'), images: [] };
    }

    // 1. 社团私有配装最高优先级（包括 JSON 特调或 guild-data/builds/<星灵>.png 图片覆盖）
    const guildHits = findBuilds(q, { source: 'guild' });
    if (guildHits.length > 0) {
      return formatStructuredBuild(guildHits[0]);
    }

    // 2. 公开 12 星灵配装：优先调用米游社「攻略组崩崩泥头车」最新一期星灵配装图（有图只发纯图）
    const starName = normalizeConstellation(q);
    if (starName && miyousheService) {
      try {
        const remote = await miyousheService.getConstellationBuild(starName, { force });
        if (remote) {
          if (remote.images?.length) {
            return { text: '', images: remote.images };
          }
          return {
            text: `【空想星灵·${remote.star}】${remote.title}\n${remote.url}`,
            images: [],
          };
        }
      } catch {
        // 米游社离线或未命中缓存时自动降级到本地 JSON
      }
    }

    // 3. 本地公开 JSON 兜底
    const publicHits = findBuilds(q, { source: 'public' });
    if (publicHits.length > 0) {
      return formatStructuredBuild(publicHits[0]);
    }

    return {
      text: `暂未找到「${q}」的配装。可直接发 12 星灵配装（如：水瓶配装、处女配装、狮子配装）或发「配装表」查看完整列表。`,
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
          return { text: '当前版本周期内暂无新的「祈愿解析」帖（活动祈愿过期后会自动隐藏）。', images: [] };
        }
        return { text: `暂未获取到最新的专题攻略（${sectionKey}）。`, images: [] };
      }
      if (topic.images?.length) {
        return { text: '', images: topic.images };
      }
      return {
        text: `【${topic.label}】${topic.title}\n${topic.url}`,
        images: [],
      };
    } catch (err) {
      return { text: `拉取米游社攻略失败（${err.message || '网络异常'}），请稍后再试。`, images: [] };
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
        const list = res.posts
          .map(p => `· ${p.title}（https://www.miyoushe.com/bh2/article/${p.id}）`)
          .join('\n');
        return {
          text: `【近期装备测评 · @${res.author}】\n${list}\n（发「测评 关键词」可直接看单篇图，如：测评 塞可）`,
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
      return {
        text: `${res.title}\n${res.url}`,
        images: [],
      };
    } catch (err) {
      return { text: `拉取装备测评失败（${err.message || '网络异常'}）。`, images: [] };
    }
  }

  function formatAlternativeReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) {
      return '直接发「<装备名>替代」或「<装备名>下位」即可，例如：黑天鹅替代、冰饮下位、金舞替代';
    }

    const data = store.get();
    const qNorm = normalizeEquipName(q);
    const resolved = equipService ? equipService.lookup(q) : { ok: false };
    const resolvedTitleNorm = resolved.ok ? normalizeEquipName(resolved.equip.title) : '';

    const matchedEntries = [];
    for (const build of data.builds) {
      for (const alt of build.alternatives || []) {
        const names = [alt.target, ...(alt.aliases || [])];
        const hit =
          matchesKeyword(qNorm, names) ||
          (resolvedTitleNorm && matchesKeyword(resolvedTitleNorm, names));
        if (hit) {
          matchedEntries.push({ build, alt });
        }
      }
    }

    if (!matchedEntries.length) {
      return `暂未收录「${q}」的专项下位替代记录。你可以发「查 ${q}」看它的技能词条，按同乘区（全伤/武器伤/易伤/载弹）找背包里的同类装备替补。`;
    }

    const lines = [`「${q}」下位替代参考：`];
    for (const { build, alt } of matchedEntries) {
      lines.push(`【${build.title}】${sourceBadge(build._source)}`);
      lines.push(`· 原件：${alt.target}`);
      lines.push(`· 可替换为：${(alt.replaceWith || []).join(' → ')}`);
      if (alt.note) lines.push(`· 说明：${alt.note}`);
    }
    return lines.join('\n');
  }

  function formatShopReply(shopType, rawItemQuery = '') {
    const data = store.get();
    const itemQuery = String(rawItemQuery || '').trim();

    if (shopType === 'mystery') {
      const items = data.shops?.sources?.mystery?.items || [];
      if (!itemQuery) {
        return `【万神屋推荐兑换】（共 ${items.length} 件）：\n${items.join('、') || '暂无数据'}`;
      }
      const qNorm = normalizeEquipName(itemQuery);
      const resolved = equipService ? equipService.lookup(itemQuery) : { ok: false };
      const targetNorm = resolved.ok ? normalizeEquipName(resolved.equip.title) : qNorm;
      const hit = items.find(name => {
        const n = normalizeEquipName(name);
        return n === qNorm || n === targetNorm || n.includes(qNorm);
      });
      return hit
        ? `「${hit}」在【万神屋】推荐兑换名单内，缺对应体系拼图时可以考虑换。`
        : `「${itemQuery}」不在当前万神屋优先推荐名单中（当前推荐：${items.join('、')}）。`;
    }

    const tiers = data.exchange?.tiers || [];
    if (!itemQuery) {
      const ver = data.exchange?.version ? ` (${data.exchange.version})` : '';
      const lines = [`【垃圾屋（共鸣屋）兑换推荐】${ver}`];
      for (const tier of tiers) {
        const names = (tier.items || []).map(pair => pair[0]).join('、');
        lines.push(`▶ ${tier.tag} ${tier.name}（${tier.desc}）：\n  ${names}`);
        if (tier.group?.[0] && Array.isArray(tier.group[1])) {
          const gNames = tier.group[1].map(pair => pair[0]).join('、');
          lines.push(`  [${tier.group[0]}]：${gNames}`);
        }
      }
      lines.push('（可发「垃圾屋 装备名」单独查某件装备在几档）');
      return lines.join('\n');
    }

    const qNorm = normalizeEquipName(itemQuery);
    const resolved = equipService ? equipService.lookup(itemQuery) : { ok: false };
    const targetNorm = resolved.ok ? normalizeEquipName(resolved.equip.title) : qNorm;

    for (const tier of tiers) {
      for (const [name] of tier.items || []) {
        const n = normalizeEquipName(name);
        if (n === qNorm || n === targetNorm || n.includes(qNorm)) {
          return `「${name}」位于垃圾屋【${tier.tag} · ${tier.name}】档：${tier.desc}。`;
        }
      }
      if (Array.isArray(tier.group?.[1])) {
        for (const [name] of tier.group[1]) {
          const n = normalizeEquipName(name);
          if (n === qNorm || n === targetNorm || n.includes(qNorm)) {
            return `「${name}」位于垃圾屋【${tier.tag} · ${tier.group[0]}】专项推荐组。`;
          }
        }
      }
    }
    return `「${itemQuery}」不在当前垃圾屋（共鸣屋）T1~T3 推荐兑换表里，共鸣紧缺时建议优先换 T1 通用强件。`;
  }

  function formatMechanicsReply(rawQuery = '') {
    const data = store.get();
    const q = normalizeEquipName(rawQuery);
    if (!q) {
      const list = data.mechanics.map(t => `· ${t.title}（发「机制 ${t.id}」查看）`).join('\n');
      return `可查机制速查：\n${list}`;
    }
    const hit = data.mechanics.find(t =>
      matchesKeyword(q, [t.id, t.title, ...(t.keywords || [])])
    );
    if (!hit) {
      const list = data.mechanics.map(t => t.id).join(' / ');
      return `未找到机制词条「${rawQuery}」，目前可查：${list}`;
    }
    const lines = [`【${hit.title}】`, hit.summary];
    if (hit.table) {
      lines.push('1~15层数值（重点看9层与15层）：');
      for (const [label, arr] of Object.entries(hit.table)) {
        lines.push(`· ${label}：1层=${arr[0]} | 6层=${arr[5]} | 9层=${arr[8]} | 15层=${arr[14]}`);
      }
    }
    return lines.join('\n');
  }

  function formatGuildRulesReply() {
    const data = store.get();
    if (!data.guild.mounted || !data.guild.rules) {
      return '当前尚未挂载社团私有团规（本地可将 guild-data.example 复制为 guild-data 后编辑 rules.md）。';
    }
    return data.guild.rules;
  }

  function formatWarAssignmentReply(rawStage = '') {
    const data = store.get();
    const assignments = data.guild.warAssignments || {};
    const current = assignments.current || Object.values(assignments)[0];
    if (!data.guild.mounted || !current) {
      return '当前尚未配置社团团战作业（请在私有目录 guild-data/war-assignments/current.json 中填写本期作业）。';
    }

    const q = normalizeEquipName(rawStage);
    if (q && Array.isArray(current.stages)) {
      const stage = current.stages.find(s =>
        matchesKeyword(q, [s.key, s.name])
      );
      if (stage) {
        const lines = [
          `【${current.season || '社团团战作业'} · ${stage.name}】`,
          `· 机制要点：${stage.mechanic || '无'}`,
          `· 推荐体系：${(stage.recommended || []).join(' / ')}`,
        ];
        if (stage.lowBudget) lines.push(`· 平民/下位：${stage.lowBudget}`);
        if (stage.tips) lines.push(`· 出刀提醒：${stage.tips}`);
        return lines.join('\n');
      }
    }

    const lines = [
      `【${current.season || '本期团战作业'}】${current.updated ? `（更新：${current.updated}）` : ''}`,
    ];
    if (current.overview) lines.push(current.overview);
    for (const s of current.stages || []) {
      lines.push(`▶ [${s.key}] ${s.name}：推荐 ${(s.recommended || []).join(' / ')}`);
      if (s.lowBudget) lines.push(`   下位方案：${s.lowBudget}`);
    }
    if (current.stages?.length) {
      lines.push('（发「作业 关卡序号」如「作业 3」可看单关详细注意）');
    }
    return lines.join('\n');
  }

  function matchQa(rawText, { exactOnly = false } = {}) {
    const q = normalizeEquipName(rawText);
    if (!q) return null;
    const data = store.get();
    for (const item of data.qa) {
      const keys = [...(item.keywords || []), item.question || ''];
      for (const kw of keys) {
        const k = normalizeEquipName(kw);
        if (!k) continue;
        if (exactOnly ? q === k : (q === k || q.includes(k))) {
          return {
            ...item,
            formatted: `【${item.question}】${sourceBadge(item._source)}\n${item.answer}`,
          };
        }
      }
    }
    return null;
  }

  return {
    findBuilds,
    formatBuildReply,
    formatMiyousheTopicReply,
    formatReviewReply,
    formatAlternativeReply,
    formatShopReply,
    formatMechanicsReply,
    formatGuildRulesReply,
    formatWarAssignmentReply,
    matchQa,
  };
}
