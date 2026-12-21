import { buildBh2CanvasDefsAndBg, buildSkillBannerSvg, escXml, svgToPng } from './card-renderer.mjs';

const FONT = 'PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Microsoft YaHei, sans-serif';

function cleanDisplay(str) {
  return String(str ?? '')
    .replace(/[\u3164\u115f\u1160\u2000-\u200f\u2028-\u202f\u205f\u3000]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function clip(str, maxChars) {
  const arr = [...cleanDisplay(str)];
  return arr.length > maxChars ? arr.slice(0, maxChars - 1).join('') + '…' : arr.join('');
}

/**
 * 1. 玩家资料卡（原生崩坏2底纹风格，紧凑无冗余提示语）
 */
export function renderPlayerRecordCard(rec) {
  const W = 640;
  const PAD = 34;
  const INNER = W - PAD * 2;
  const parts = [];
  let y = 24;

  parts.push(`<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#eb9d34" font-family="${FONT}" font-size="28" font-weight="800">崩坏学园2 玩家资料卡</text>`);
  y += 46;

  // 角色主信息（无 AI 大色块框）
  const ch = escXml([...String(rec.nickname || '?')][0] || '?');
  parts.push(`<rect x="${PAD}" y="${y}" width="92" height="92" rx="16" fill="#4f95c9"/>`);
  parts.push(`<text x="${PAD + 46}" y="${y + 61}" text-anchor="middle" fill="#ffffff" font-family="${FONT}" font-size="42" font-weight="800">${ch}</text>`);

  const tx = PAD + 112;
  parts.push(`<text x="${tx}" y="${y + 30}" fill="#363a40" font-family="${FONT}" font-size="28" font-weight="800">${escXml(clip(rec.nickname || `UID ${rec.uid}`, 13))}</text>`);
  const guildLabel = rec.guild.name
    ? `${rec.guild.name}${rec.guild.id ? ` [${rec.guild.id}]` : ''}`
    : '未加入社团';
  parts.push(`<text x="${tx}" y="${y + 60}" fill="#3a86c8" font-family="${FONT}" font-size="21" font-weight="800">${escXml(guildLabel)}</text>`);
  parts.push(`<text x="${tx}" y="${y + 87}" fill="#656c75" font-family="${FONT}" font-size="19" font-weight="700">LV.${rec.level || '-'}   ${escXml(rec.serverLabel)} · ID ${escXml(rec.uid)}   VIP ${rec.vipLevel}</text>`);
  y += 112;

  parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="#e6e1d6" stroke-width="1.5"/>`);
  y += 18;

  // 双列无框游戏数据
  const rankVal =
    rec.guild.battleRank || rec.guild.stageRank
      ? `团战#${rec.guild.battleRank || '-'} / 团本#${rec.guild.stageRank || '-'}`
      : '-';
  const stats = [
    { label: '游戏时长', val: `${rec.playHours} 小时` },
    { label: '社团排行', val: rankVal },
    { label: '装备图鉴', val: String(rec.handbookCount) },
    { label: '看板收集', val: rec.postRatePct },
    { label: '拥有使魔', val: String(rec.petCount) },
    { label: '拥有萌章', val: String(rec.emblemCount) },
    { label: '达成成就', val: String(rec.achieveCount) },
  ];

  const colX = [PAD + 10, PAD + 292];
  stats.forEach((s, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = colX[col];
    const sy = y + row * 36 + 22;
    parts.push(
      `<text x="${sx}" y="${sy}" font-family="${FONT}" font-size="22" font-weight="800"><tspan fill="#575d63">${escXml(s.label)}</tspan><tspan dx="12" fill="#3a92d8">${escXml(s.val)}</tspan></text>`,
    );
  });
  y += Math.ceil(stats.length / 2) * 36 + 16;

  // 近期参团横幅
  parts.push(buildSkillBannerSvg({ x: PAD, y, width: 420, title: '近期参团记录' }));
  y += 50;

  const stText = rec.stage.exists
    ? `团本 · ${rec.stage.mapName}：贡献 ${rec.stage.totalRatePct}%（${rec.stage.hits.length} 刀）`
    : '团本：暂无记录';
  const latestBattle = rec.battles[0];
  const btText = latestBattle
    ? `团战 · 对阵 ${cleanDisplay(latestBattle.opponentName || latestBattle.name2)}：贡献 ${latestBattle.totalRatePct}%（${latestBattle.hits.length} 刀）`
    : '团战：暂无记录';

  parts.push(`<text x="${PAD + 8}" y="${y + 18}" fill="#444950" font-family="${FONT}" font-size="20" font-weight="700">${escXml(clip(stText, 32))}</text>`);
  y += 32;
  parts.push(`<text x="${PAD + 8}" y="${y + 18}" fill="#444950" font-family="${FONT}" font-size="20" font-weight="700">${escXml(clip(btText, 32))}</text>`);
  y += 42;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">
  ${buildBh2CanvasDefsAndBg(W, y)}
  ${parts.join('\n  ')}
</svg>`;
  return svgToPng(svg);
}

/**
 * 2. 团战出刀明细卡
 */
export function renderBattleDetailCard(rec, matchIndex = 0) {
  const W = 700;
  const PAD = 34;
  const INNER = W - PAD * 2;
  const parts = [];
  let y = 24;

  const matches = rec.battles || [];
  const idx = Math.max(0, Math.min(matches.length - 1, matchIndex));
  const cur = matches[idx];

  parts.push(`<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#eb9d34" font-family="${FONT}" font-size="28" font-weight="800">崩坏学园2 团战明细</text>`);
  y += 44;

  const subHeader = `${rec.nickname || rec.uid} (${rec.uid})   ${rec.guild.name ? `${rec.guild.name} [${rec.guild.id}]` : ''}   S${rec.guild.seasonId || '-'} #${rec.guild.battleRank || '-'} (${rec.guild.battlePoint}分)`;
  parts.push(`<text x="${W / 2}" y="${y + 18}" text-anchor="middle" fill="#477cb8" font-family="${FONT}" font-size="20" font-weight="700">${escXml(cleanDisplay(subHeader))}</text>`);
  y += 34;

  if (matches.length > 0) {
    parts.push(buildSkillBannerSvg({ x: PAD, y, width: 380, title: '近期场次' }));
    y += 46;
    matches.slice(0, 4).forEach((m, i) => {
      const active = i === idx;
      if (active) {
        parts.push(`<rect x="${PAD}" y="${y}" width="${INNER}" height="36" rx="6" fill="#f7efe0"/>`);
      }
      const vsText = `#${i + 1}  ${(m.startTimeText || '').slice(5)}  vs ${cleanDisplay(m.opponentName || m.name2)}（${m.mapName}）`;
      parts.push(`<text x="${PAD + 10}" y="${y + 25}" fill="${active ? '#c97512' : '#4a5058'}" font-family="${FONT}" font-size="19" font-weight="${active ? '800' : '600'}">${escXml(clip(vsText, 30))}</text>`);
      const pctColor = m.totalRateNum > 0 ? '#3a92d8' : '#d94848';
      parts.push(`<text x="${W - PAD - 10}" y="${y + 25}" text-anchor="end" fill="${pctColor}" font-family="${FONT}" font-size="19" font-weight="800">${m.totalRatePct}% (${m.hits.length}刀)</text>`);
      y += 38;
    });
    y += 10;
  }

  if (cur) {
    parts.push(
      buildSkillBannerSvg({
        x: PAD,
        y,
        width: INNER,
        title: `#${idx + 1} 出刀记录 · vs ${cleanDisplay(cur.opponentName || cur.name2)}`,
        gold: true,
      }),
    );
    y += 48;

    const colsX = [PAD + 10, PAD + 118, PAD + 290, PAD + 430, W - PAD - 10];
    parts.push(`<text x="${colsX[0]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">刀序</text>`);
    parts.push(`<text x="${colsX[1]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">进点时间</text>`);
    parts.push(`<text x="${colsX[2]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">点位</text>`);
    parts.push(`<text x="${colsX[3]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">耗时</text>`);
    parts.push(`<text x="${colsX[4]}" y="${y + 20}" text-anchor="end" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">同步率</text>`);
    parts.push(`<line x1="${PAD}" y1="${y + 28}" x2="${W - PAD}" y2="${y + 28}" stroke="#dcd8ce" stroke-width="1.5"/>`);
    y += 32;

    if (cur.hits.length === 0) {
      parts.push(`<text x="${W / 2}" y="${y + 30}" text-anchor="middle" fill="#d94848" font-family="${FONT}" font-size="20" font-weight="700">本场未出刀 (0.0%)</text>`);
      y += 44;
    } else {
      cur.hits.forEach((h, i) => {
        if (i > 0) parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="#eeeae0" stroke-width="1"/>`);
        parts.push(`<text x="${colsX[0]}" y="${y + 27}" fill="#656c75" font-family="${FONT}" font-size="19" font-weight="700">第${h.index}刀</text>`);
        parts.push(`<text x="${colsX[1]}" y="${y + 27}" fill="#3f454d" font-family="${FONT}" font-size="19" font-weight="600">${escXml(h.enterText)}</text>`);
        parts.push(`<text x="${colsX[2]}" y="${y + 27}" fill="#d97a16" font-family="${FONT}" font-size="20" font-weight="800">${escXml(h.pointLabel)}</text>`);
        parts.push(`<text x="${colsX[3]}" y="${y + 27}" fill="${h.passSec > 0 ? '#3f454d' : '#9aa1aa'}" font-family="${FONT}" font-size="19" font-weight="600">${h.passSec > 0 ? `${h.passSec}秒` : '退出'}</text>`);
        parts.push(`<text x="${colsX[4]}" y="${y + 27}" text-anchor="end" fill="#3a92d8" font-family="${FONT}" font-size="20" font-weight="800">${h.ratePct}%</text>`);
        y += 38;
      });
    }
  }

  y += 20;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">
  ${buildBh2CanvasDefsAndBg(W, y)}
  ${parts.join('\n  ')}
</svg>`;
  return svgToPng(svg);
}

/**
 * 3. 团本出刀明细卡
 */
export function renderLevelDetailCard(rec) {
  const W = 660;
  const PAD = 34;
  const INNER = W - PAD * 2;
  const parts = [];
  let y = 24;

  const st = rec.stage;
  parts.push(`<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#eb9d34" font-family="${FONT}" font-size="28" font-weight="800">崩坏学园2 团本明细</text>`);
  y += 44;

  const topMeta = `${rec.nickname || rec.uid} (${rec.uid})   ${rec.guild.name ? `${rec.guild.name} [${rec.guild.id}]` : ''}   团本排行: ${st.rank || '-'}`;
  parts.push(`<text x="${W / 2}" y="${y + 18}" text-anchor="middle" fill="#477cb8" font-family="${FONT}" font-size="20" font-weight="700">${escXml(cleanDisplay(topMeta))}</text>`);
  y += 34;

  parts.push(
    buildSkillBannerSvg({
      x: PAD,
      y,
      width: INNER,
      title: `${st.mapName} · 总贡献 ${st.totalRatePct}% (${st.hits.length}刀)`,
      badgeText: st.clearDurationText !== '-' ? `全团 ${st.clearDurationText}` : '',
    }),
  );
  y += 48;

  const colsX = [PAD + 10, PAD + 135, PAD + 315, PAD + 455, W - PAD - 10];
  parts.push(`<text x="${colsX[0]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">刀序</text>`);
  parts.push(`<text x="${colsX[1]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">进点时间</text>`);
  parts.push(`<text x="${colsX[2]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">关卡</text>`);
  parts.push(`<text x="${colsX[3]}" y="${y + 20}" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">耗时</text>`);
  parts.push(`<text x="${colsX[4]}" y="${y + 20}" text-anchor="end" fill="#6e7785" font-family="${FONT}" font-size="19" font-weight="700">贡献率</text>`);
  parts.push(`<line x1="${PAD}" y1="${y + 28}" x2="${W - PAD}" y2="${y + 28}" stroke="#dcd8ce" stroke-width="1.5"/>`);
  y += 32;

  if (st.hits.length === 0) {
    parts.push(`<text x="${W / 2}" y="${y + 30}" text-anchor="middle" fill="#d94848" font-family="${FONT}" font-size="20" font-weight="700">本期暂无记录 (0.0%)</text>`);
    y += 44;
  } else {
    st.hits.forEach((h, i) => {
      if (i > 0) parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="#eeeae0" stroke-width="1"/>`);
      parts.push(`<text x="${colsX[0]}" y="${y + 27}" fill="#656c75" font-family="${FONT}" font-size="19" font-weight="700">第${h.index}刀</text>`);
      parts.push(`<text x="${colsX[1]}" y="${y + 27}" fill="#3f454d" font-family="${FONT}" font-size="19" font-weight="600">${escXml(h.enterText)}</text>`);
      parts.push(`<text x="${colsX[2]}" y="${y + 27}" fill="#d97a16" font-family="${FONT}" font-size="20" font-weight="800">${escXml(h.stageLabel)}</text>`);
      parts.push(`<text x="${colsX[3]}" y="${y + 27}" fill="#656c75" font-family="${FONT}" font-size="19" font-weight="600">${h.passSec > 0 ? `${h.passSec}秒` : '-'}</text>`);
      parts.push(`<text x="${colsX[4]}" y="${y + 27}" text-anchor="end" fill="#3a92d8" font-family="${FONT}" font-size="20" font-weight="800">${h.ratePct}%</text>`);
      y += 38;
    });
  }

  y += 20;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">
  ${buildBh2CanvasDefsAndBg(W, y)}
  ${parts.join('\n  ')}
</svg>`;
  return svgToPng(svg);
}

/**
 * 4. 社团资料卡（对标原版奈奈园社团资料卡视觉排版）
 */
export function renderSocietyRosterCard(report) {
  const W = 720;
  const PAD = 30;
  const parts = [];
  let y = 24;

  parts.push(`<text x="${W / 2}" y="${y + 28}" text-anchor="middle" fill="#eb9d34" font-family="${FONT}" font-size="30" font-weight="800">崩坏学园2 社团资料卡</text>`);
  y += 46;

  const title = `${report.guildName}${report.guildId ? ` [${report.guildId}]` : ''}`;
  parts.push(`<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#3d82ab" font-family="${FONT}" font-size="28" font-weight="800">${escXml(cleanDisplay(title))}</text>`);
  y += 40;

  const metaLine = `团本排行: ${report.stageRank || '-'}     团战排行: ${report.battleRank || '-'}     人数: ${report.rows.length}`;
  parts.push(`<text x="${W / 2}" y="${y + 20}" text-anchor="middle" fill="#4f565e" font-family="${FONT}" font-size="21" font-weight="700">${escXml(metaLine)}</text>`);
  y += 34;

  if (report.stageMap) {
    parts.push(`<text x="${PAD + 6}" y="${y + 18}" fill="#4f565e" font-family="${FONT}" font-size="18" font-weight="700"><tspan fill="#4a5158">本期团本: </tspan><tspan fill="#de8b26">${escXml(report.stageMap)}${report.stageClearText && report.stageClearText !== '-' ? `（耗时 ${report.stageClearText}）` : ''}</tspan></text>`);
    y += 26;
  }
  if (report.battleOpponent) {
    parts.push(`<text x="${PAD + 6}" y="${y + 18}" fill="#4f565e" font-family="${FONT}" font-size="18" font-weight="700"><tspan fill="#4a5158">最新团战: </tspan><tspan fill="#de8b26">vs ${escXml(cleanDisplay(report.battleOpponent))}${report.battleMap ? ` · ${escXml(report.battleMap)}` : ''}</tspan></text>`);
    y += 28;
  }

  y += 8;
  parts.push(`<text x="${W / 2}" y="${y + 22}" text-anchor="middle" fill="#3d82ab" font-family="${FONT}" font-size="24" font-weight="800">团员列表</text>`);
  y += 34;

  const colsX = [PAD + 6, PAD + 168, PAD + 292, W - PAD - 120, W - PAD - 6];
  parts.push(`<text x="${colsX[0]}" y="${y + 20}" fill="#3d82ab" font-family="${FONT}" font-size="20" font-weight="800">群员</text>`);
  parts.push(`<text x="${colsX[1]}" y="${y + 20}" fill="#3d82ab" font-family="${FONT}" font-size="20" font-weight="800">UID</text>`);
  parts.push(`<text x="${colsX[2]}" y="${y + 20}" fill="#3d82ab" font-family="${FONT}" font-size="20" font-weight="800">昵称</text>`);
  parts.push(`<text x="${colsX[3]}" y="${y + 20}" text-anchor="end" fill="${report.sortBy === 'stage' ? '#de8b26' : '#3d82ab'}" font-family="${FONT}" font-size="20" font-weight="800">团本</text>`);
  parts.push(`<text x="${colsX[4]}" y="${y + 20}" text-anchor="end" fill="${report.sortBy === 'battle' ? '#de8b26' : '#3d82ab'}" font-family="${FONT}" font-size="20" font-weight="800">团战</text>`);
  parts.push(`<line x1="${PAD}" y1="${y + 28}" x2="${W - PAD}" y2="${y + 28}" stroke="#c9cfd6" stroke-width="1.5"/>`);
  y += 32;

  report.rows.forEach(r => {
    parts.push(`<text x="${colsX[0]}" y="${y + 27}" fill="#454b52" font-family="${FONT}" font-size="19" font-weight="700">${escXml(clip(r.qqName || '', 8))}</text>`);
    parts.push(`<text x="${colsX[1]}" y="${y + 27}" fill="#5e656d" font-family="${FONT}" font-size="19" font-weight="600">${escXml(r.uid)}</text>`);
    const tag = r.ok && report.guildId && r.guildId && r.guildId !== report.guildId ? '*' : '';
    parts.push(`<text x="${colsX[2]}" y="${y + 27}" fill="#3a3f45" font-family="${FONT}" font-size="19" font-weight="700">${escXml(clip((r.nickname || '-') + tag, 10))}</text>`);

    if (!r.ok) {
      parts.push(`<text x="${colsX[4]}" y="${y + 27}" text-anchor="end" fill="#9aa1aa" font-family="${FONT}" font-size="18" font-weight="600">${escXml(r.errorShort)}</text>`);
    } else {
      const sCol = r.stagePct > 0 ? '#555c63' : '#d65a5a';
      const bCol = r.battlePct > 0 ? '#555c63' : '#d65a5a';
      parts.push(`<text x="${colsX[3]}" y="${y + 27}" text-anchor="end" fill="${sCol}" font-family="${FONT}" font-size="19" font-weight="700">${escXml(r.stagePctText)}</text>`);
      parts.push(`<text x="${colsX[4]}" y="${y + 27}" text-anchor="end" fill="${bCol}" font-family="${FONT}" font-size="19" font-weight="700">${escXml(r.battlePctText)}</text>`);
    }
    parts.push(`<line x1="${PAD}" y1="${y + 38}" x2="${W - PAD}" y2="${y + 38}" stroke="#ece9e1" stroke-width="1"/>`);
    y += 38;
  });

  y += 18;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">
  ${buildBh2CanvasDefsAndBg(W, y)}
  ${parts.join('\n  ')}
</svg>`;
  return svgToPng(svg);
}
