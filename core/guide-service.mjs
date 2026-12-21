import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';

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

export function createGuideService({ store, equipService }) {
  function findBuilds(rawQuery) {
    const data = store.get();
    const q = normalizeEquipName(rawQuery);
    if (!q) return data.builds;
    return data.builds.filter(b =>
      matchesKeyword(q, [b.id, b.title, ...(b.keywords || [])])
    );
  }

  function formatBuildReply(rawQuery) {
    const data = store.get();
    const q = String(rawQuery || '').trim();
    if (!q) {
      if (!data.builds.length) return '当前暂无收录的体系配装。';
      const list = data.builds
        .map(b => `· ${b.title} ${sourceBadge(b._source)}（发「/配装 ${b.keywords?.[0] || b.id}」查看）`)
        .join('\n');
      return `当前可查配装列表：\n${list}`;
    }

    const hits = findBuilds(q);
    if (!hits.length) {
      const available = data.builds.map(b => b.keywords?.[0] || b.title).join('、');
      return `暂未收录「${q}」的配装表。目前已收录：${available || '无'}。`;
    }

    const build = hits[0]; // guild-data 配装在 loader 中已排在前面，且同 id 已覆盖公共版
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

    lines.push('（缺装备可发「/替代 装备名」查平民下位替代）');
    return lines.join('\n');
  }

  function formatAlternativeReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) {
      return '用法：/替代 <装备名或简称>，例如：/替代 黑天鹅、/替代 冰饮、/替代 金舞';
    }

    const data = store.get();
    const qNorm = normalizeEquipName(q);
    // 同时尝试解析装备标准全名，让输入任意别名都能命中下位替代条目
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
      return `暂未收录「${q}」的专项下位替代记录。你可以先发「/查 ${q}」看它的技能机制，按同乘区（全伤/武器伤/易伤/载弹）找背包里的同类装备替补。`;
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

    // 默认：垃圾屋（共鸣屋）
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
      lines.push('（可发「/垃圾屋 装备名」单独查某件装备在几档）');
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
      const list = data.mechanics.map(t => `· ${t.title}（发「/机制 ${t.id}」查看）`).join('\n');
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
      lines.push('（发「/作业 关卡序号」如「/作业 3」可看单关详细注意）');
    }
    return lines.join('\n');
  }

  function matchQa(rawText) {
    const q = normalizeEquipName(rawText);
    if (!q) return null;
    const data = store.get();
    // loader 已经把 guild-data/qa.json 放在 data/faq.json 前面，确保私有问答优先命中
    for (const item of data.qa) {
      const keys = [...(item.keywords || []), item.question || ''];
      for (const kw of keys) {
        const k = normalizeEquipName(kw);
        if (k && (q === k || q.includes(k))) {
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
    formatBuildReply,
    formatAlternativeReply,
    formatShopReply,
    formatMechanicsReply,
    formatGuildRulesReply,
    formatWarAssignmentReply,
    matchQa,
  };
}
