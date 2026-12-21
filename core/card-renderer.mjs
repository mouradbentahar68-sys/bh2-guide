import { execFileSync } from 'node:child_process';

const FONT_STACK = 'PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Microsoft YaHei, sans-serif';
const NO_LINE_START = new Set('，。；：、！？）)%」』,.;:!?'.split(''));
const NUM_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)]*\))?%?/g;

const RARITY_RING = {
  1: '#a7adbb',
  2: '#7fbf8e',
  3: '#5aa6e0',
  4: '#a678e6',
  5: '#f0a63a',
  6: '#ef6b5b',
  7: '#e5487f',
};

const TYPE_LABELS = {
  weapon: '武器',
  passiveSkill: '徽章',
  costume: '服装',
  pet: '使魔',
};

const DAMAGE_LABELS = {
  physic: '物理',
  fire: '火焰',
  snow: '冰霜',
  power: '雷电',
  light: '能量',
  poison: '毒素',
};

let rsvgAvailable = null;
export function hasRsvgConvert() {
  if (rsvgAvailable !== null) return rsvgAvailable;
  try {
    execFileSync('rsvg-convert', ['--version'], { stdio: 'ignore' });
    rsvgAvailable = true;
  } catch {
    rsvgAvailable = false;
  }
  return rsvgAvailable;
}

export function svgToPng(svgString) {
  if (!hasRsvgConvert()) return null;
  try {
    return execFileSync('rsvg-convert', ['--format=png'], {
      input: svgString,
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanSkillText(text) {
  return String(text ?? '')
    .replace(/#!ALB\([^)]*\)/g, '')
    .replace(/#n/g, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function charVisualWidth(ch, fontSize) {
  const code = ch.charCodeAt(0);
  if (code <= 0x7f) {
    if ('iIl1|.,:;!\' '.includes(ch)) return fontSize * 0.34;
    if ('MW@%'.includes(ch)) return fontSize * 0.78;
    return fontSize * 0.56;
  }
  return fontSize * 1.02;
}

function tokenVisualWidth(tok, fontSize) {
  let sum = 0;
  for (const ch of tok) sum += charVisualWidth(ch, fontSize);
  return sum;
}

const WRAP_TOKEN_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)\n]{1,16}\))?%?|[A-Za-z0-9_./+\-]+|./gu;

function wrapTextLines(text, fontSize, maxWidth) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    if (!para) {
      lines.push('');
      continue;
    }
    const rawTokens = para.match(WRAP_TOKEN_RE) || [];
    let cur = '';
    let width = 0;
    for (const tok of rawTokens) {
      const tw = tokenVisualWidth(tok, fontSize);
      if (tw > maxWidth) {
        for (const ch of [...tok]) {
          const cw = charVisualWidth(ch, fontSize);
          if (width + cw > maxWidth && cur.length > 0 && !NO_LINE_START.has(ch)) {
            lines.push(cur);
            cur = ch;
            width = cw;
          } else {
            cur += ch;
            width += cw;
          }
        }
        continue;
      }
      if (width + tw > maxWidth && cur.length > 0 && !NO_LINE_START.has(tok)) {
        lines.push(cur);
        cur = tok;
        width = tw;
      } else {
        cur += tok;
        width += tw;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

function highlightNumbersXml(line) {
  let out = '';
  let last = 0;
  for (const m of line.matchAll(NUM_RE)) {
    if (m.index > last) out += escXml(line.slice(last, m.index));
    out += `<tspan fill="#2680eb" font-weight="700">${escXml(m[0])}</tspan>`;
    last = m.index + m[0].length;
  }
  if (last < line.length) out += escXml(line.slice(last));
  return out;
}

function starPolygonPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.46 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

/**
 * 渲染多结果「装备查询」深色编号卡片（最多 30 条）
 */
export function renderCandidateListCard(candidates, { maxDisplay = 30 } = {}) {
  const items = candidates.slice(0, maxDisplay);
  const twoCols = items.length > 12;
  const W = twoCols ? 920 : 620;
  const PAD_X = 44;
  const rows = twoCols ? Math.ceil(items.length / 2) : items.length;
  const ROW_H = 48;
  const HEADER_H = 100;
  const FOOTER_H = 106;
  const H = HEADER_H + rows * ROW_H + FOOTER_H;
  const colW = twoCols ? (W - PAD_X * 2 - 28) / 2 : (W - PAD_X * 2);

  const itemEls = items.map((item, idx) => {
    const col = twoCols ? Math.floor(idx / rows) : 0;
    const row = twoCols ? (idx % rows) : idx;
    const x = PAD_X + col * (colW + 28);
    const y = HEADER_H + row * ROW_H + 32;
    const label = `${idx + 1}. ${item.displayTitle || item.title}`;
    const maxChars = twoCols ? 15 : 21;
    const clipped = [...label].length > maxChars ? [...label].slice(0, maxChars - 1).join('') + '…' : label;
    return `<text x="${x}" y="${y}" fill="#61a8ff" font-family="${FONT_STACK}" font-size="28" font-weight="700">${escXml(clipped)}</text>`;
  });

  const fy = HEADER_H + rows * ROW_H + 36;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" rx="24" fill="#1e2027"/>
  <text x="${PAD_X}" y="66" fill="#f3f5f9" font-family="${FONT_STACK}" font-size="36" font-weight="800">装备查询</text>
  ${itemEls.join('\n  ')}
  <text x="${PAD_X}" y="${fy}" fill="#e2b361" font-family="${FONT_STACK}" font-size="24" font-weight="700">输入编号查询对应装备，1分钟内有效</text>
  <text x="${W - PAD_X}" y="${fy + 40}" text-anchor="end" fill="#cca052" font-family="${FONT_STACK}" font-size="22" font-weight="600">* 单次查询最多显示${maxDisplay}条</text>
</svg>`;

  return svgToPng(svg);
}

/**
 * 渲染单件「崩坏学园2 装备图鉴卡」PNG
 */
export function renderEquipDetailCard(item, { iconBuf = null } = {}) {
  const W = 920;
  const PAD = 52;
  const INNER_W = W - PAD * 2;
  const parts = [];

  let y = 44;
  // 顶部栏
  parts.push(`<text x="${PAD}" y="${y + 26}" fill="#d89228" font-family="${FONT_STACK}" font-size="30" font-weight="800">崩坏学园2 装备图鉴卡</text>`);
  if (item.id) {
    parts.push(`<text x="${W - PAD}" y="${y + 24}" text-anchor="end" fill="#8b93a7" font-family="${FONT_STACK}" font-size="24" font-weight="600">No.${escXml(item.id)}</text>`);
  }
  y += 54;

  // 图标框 + 标题/星级/等级类别
  const ICON_BOX = 176;
  const ring = RARITY_RING[item.rarity] || '#cfd5e6';
  parts.push(`<rect x="${PAD}" y="${y}" width="${ICON_BOX}" height="${ICON_BOX}" rx="24" fill="#eef1fb" stroke="${ring}" stroke-width="4.5"/>`);
  if (iconBuf) {
    const b64 = iconBuf.toString('base64');
    const padIn = 12;
    parts.push(`<image x="${PAD + padIn}" y="${y + padIn}" width="${ICON_BOX - padIn * 2}" height="${ICON_BOX - padIn * 2}" href="data:image/png;base64,${b64}" preserveAspectRatio="xMidYMid meet"/>`);
  } else {
    const shortCh = escXml([...String(item.title || '?')][0] || '?');
    parts.push(`<text x="${PAD + ICON_BOX / 2}" y="${y + ICON_BOX / 2 + 18}" text-anchor="middle" fill="#7c86a2" font-family="${FONT_STACK}" font-size="56" font-weight="800">${shortCh}</text>`);
  }

  const tx = PAD + ICON_BOX + 32;
  const tw = W - PAD - tx;
  const titleLines = wrapTextLines(item.title || '未知装备', 44, tw);
  let ty = y + 42;
  for (const line of titleLines) {
    parts.push(`<text x="${tx}" y="${ty}" fill="#1d2130" font-family="${FONT_STACK}" font-size="44" font-weight="800">${escXml(line)}</text>`);
    ty += 54;
  }

  // 星级五角星
  const rarity = Math.max(0, Math.min(7, Number(item.rarity) || 0));
  if (rarity > 0) {
    const starY = ty - 10;
    for (let i = 0; i < rarity; i++) {
      const cx = tx + 18 + i * 44;
      parts.push(`<polygon points="${starPolygonPoints(cx, starY, 17)}" fill="#f6be2c" stroke="#d48b0c" stroke-width="2"/>`);
    }
    ty += 38;
  }

  const subTags = [];
  if (item.maxlv) subTags.push(`LV.${item.maxlv}`);
  const typeText = item.baseType || item.part || TYPE_LABELS[item.type] || item.type || '';
  if (typeText) subTags.push(typeText);
  if (item.seriesText && item.seriesText !== '无') subTags.push(`${item.seriesText}系`);
  if (item.damageType && DAMAGE_LABELS[item.damageType]) subTags.push(DAMAGE_LABELS[item.damageType]);
  if (subTags.length) {
    parts.push(`<text x="${tx}" y="${ty}" fill="#d88b1d" font-family="${FONT_STACK}" font-size="27" font-weight="700">${escXml(subTags.join('  '))}</text>`);
    ty += 24;
  }

  y = Math.max(y + ICON_BOX, ty) + 24;

  // 唯一装备/描述首行提示
  const note = cleanSkillText(item.desc).split('\n')[0].slice(0, 58);
  if (note) {
    parts.push(`<text x="${PAD}" y="${y + 24}" fill="#e0821a" font-family="${FONT_STACK}" font-size="25" font-weight="700">${escXml(note)}</text>`);
    y += 44;
  }

  // 面板数值块
  const stats = [];
  if (item.cost) stats.push({ label: '负重', value: String(item.cost) });
  if (item.damageMaxLv) stats.push({ label: '攻击力', value: String(item.damageMaxLv) });
  if (item.hpMaxLv) stats.push({ label: '生命值', value: String(item.hpMaxLv) });
  if (item.ammoMaxLv) stats.push({ label: '载弹', value: String(item.ammoMaxLv) });
  if (item.fireRateMaxLv) stats.push({ label: '攻速', value: `${item.fireRateMaxLv} / 秒` });
  else if (item.countDownTimeMaxLv) stats.push({ label: '冷却', value: `${item.countDownTimeMaxLv} 秒` });
  if (item.type === 'weapon' && Number(item.criticalRate) > 0) {
    stats.push({ label: '暴击率', value: `${Math.round(Number(item.criticalRate) * 1000) / 10}%` });
  }

  if (stats.length) {
    const cols = Math.min(stats.length, 4);
    const gap = 14;
    const cellW = (INNER_W - gap * (cols - 1)) / cols;
    const cellH = 92;
    stats.forEach((st, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sx = PAD + col * (cellW + gap);
      const sy = y + row * (cellH + gap);
      parts.push(`<rect x="${sx.toFixed(1)}" y="${sy}" width="${cellW.toFixed(1)}" height="${cellH}" rx="14" fill="#f4f6fb"/>`);
      parts.push(`<text x="${(sx + 20).toFixed(1)}" y="${sy + 33}" fill="#6e778c" font-family="${FONT_STACK}" font-size="22" font-weight="600">${escXml(st.label)}</text>`);
      parts.push(`<text x="${(sx + 20).toFixed(1)}" y="${sy + 72}" fill="#2368c4" font-family="${FONT_STACK}" font-size="32" font-weight="800">${escXml(st.value)}</text>`);
    });
    y += Math.ceil(stats.length / cols) * (cellH + gap) + 12;
  }

  // 技能区（含空想赋予技能 extraSkills）
  const skills = [];
  for (const s of item.skills || []) {
    const desc = cleanSkillText(s.maxLvDesc || s.desc);
    if (!desc) continue;
    skills.push({
      title: String(s.title || '技能'),
      tag: DAMAGE_LABELS[s.damageType] || '',
      desc,
    });
  }
  for (const ex of item.extraSkills || []) {
    const info = ex.info || ex;
    const desc = cleanSkillText(info.maxLvDesc || info.desc);
    if (!desc) continue;
    skills.push({
      title: `${ex.type ? `[赋予·${ex.type}] ` : ''}${info.title || '赋予技能'}`,
      tag: '',
      desc,
    });
  }

  for (const sk of skills) {
    y += 12;
    parts.push(`<rect x="${PAD}" y="${y}" width="${INNER_W}" height="58" rx="12" fill="#edf2fc"/>`);
    parts.push(`<rect x="${PAD}" y="${y}" width="8" height="58" rx="4" fill="#4482e3"/>`);
    parts.push(`<text x="${PAD + 24}" y="${y + 39}" fill="#db7c1e" font-family="${FONT_STACK}" font-size="30" font-weight="800">${escXml(sk.title)}</text>`);
    if (sk.tag) {
      parts.push(`<text x="${W - PAD - 20}" y="${y + 37}" text-anchor="end" fill="#778199" font-family="${FONT_STACK}" font-size="22" font-weight="600">${escXml(sk.tag)}</text>`);
    }
    y += 76;

    const descLines = wrapTextLines(sk.desc, 27, INNER_W - 16);
    for (const line of descLines) {
      parts.push(`<text x="${PAD + 6}" y="${y + 24}" fill="#232838" font-family="${FONT_STACK}" font-size="27" font-weight="500">${highlightNumbersXml(line)}</text>`);
      y += 42;
    }
    y += 6;
  }

  y += 28;
  const H = y;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  <rect width="${W}" height="8" fill="#4482e3"/>
  ${parts.join('\n  ')}
</svg>`;

  return svgToPng(svg);
}
