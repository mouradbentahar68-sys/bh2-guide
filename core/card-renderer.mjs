import { execFileSync } from 'node:child_process';

const FONT_STACK = 'PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Microsoft YaHei, sans-serif';
const NO_LINE_START = new Set('，。；：、！？）)%」』,.;:!?'.split(''));
const NUM_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)]*\))?%?/g;
const WRAP_TOKEN_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)\n]{1,16}\))?%?|[A-Za-z0-9_./+\-]+|./gu;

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

const DAMAGE_COLORS = {
  physic: '#8c95a6',
  fire: '#e86343',
  snow: '#4aa3df',
  power: '#9b5de5',
  light: '#e5a93b',
  poison: '#4caf73',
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

export function escXml(str) {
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

export function wrapTextLines(text, fontSize, maxWidth) {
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
    out += `<tspan fill="#3a92d8" font-weight="700">${escXml(m[0])}</tspan>`;
    last = m.index + m[0].length;
  }
  if (last < line.length) out += escXml(line.slice(last));
  return out;
}

function starPolygonPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.5 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

/**
 * 崩坏2 图鉴底纹（暖白底 + 淡星盘法阵圆环与十字微纹 + 斜纹色带 defs）
 */
export function buildBh2CanvasDefsAndBg(W, H) {
  const crosses = [];
  for (let gx = 28; gx < W; gx += 64) {
    for (let gy = 28; gy < H; gy += 64) {
      crosses.push(
        `<path d="M${gx - 3},${gy - 3} L${gx + 3},${gy + 3} M${gx + 3},${gy - 3} L${gx - 3},${gy + 3}" stroke="#e7e4dc" stroke-width="1.1" opacity="0.55"/>`,
      );
    }
  }
  const rx = W - 60;
  const ry = 56;
  const lx = 44;
  const ly = H - 48;

  return `<defs>
    <pattern id="bh2-hatch-blue" width="8" height="8" patternTransform="rotate(35)" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill="#ebf3fa"/>
      <line x1="0" y1="0" x2="0" y2="8" stroke="#d5e6f5" stroke-width="3.2"/>
    </pattern>
    <pattern id="bh2-hatch-gold" width="8" height="8" patternTransform="rotate(35)" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill="#faefe0"/>
      <line x1="0" y1="0" x2="0" y2="8" stroke="#f2dec0" stroke-width="3.2"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" rx="18" fill="#fcfbf8"/>
  <g pointer-events="none">
    ${crosses.join('\n    ')}
    <circle cx="${rx}" cy="${ry}" r="168" fill="none" stroke="#cbe0e8" stroke-width="1.4" opacity="0.55"/>
    <circle cx="${rx}" cy="${ry}" r="132" fill="none" stroke="#f1d5a7" stroke-width="8" opacity="0.24"/>
    <circle cx="${rx}" cy="${ry}" r="96" fill="none" stroke="#c8dce8" stroke-width="1.2" stroke-dasharray="6 5" opacity="0.6"/>
    <line x1="${rx - 190}" y1="${ry + 110}" x2="${rx + 30}" y2="${ry - 40}" stroke="#d5e4ec" stroke-width="1.1" opacity="0.55"/>
    <circle cx="${rx - 114}" cy="${ry + 66}" r="22" fill="#fcfbf8" stroke="#c9dde8" stroke-width="1.5" opacity="0.7"/>
    <circle cx="${rx - 114}" cy="${ry + 66}" r="12" fill="none" stroke="#d5e5ee" stroke-width="1.2" opacity="0.7"/>
    <circle cx="${lx}" cy="${ly}" r="136" fill="none" stroke="#e8decb" stroke-width="1.3" opacity="0.5"/>
    <circle cx="${lx}" cy="${ly}" r="98" fill="none" stroke="#cde1e8" stroke-width="6" opacity="0.22"/>
  </g>`;
}

/**
 * 斜切条纹技能标题横幅
 */
export function buildSkillBannerSvg({ x, y, width, title, badgeText = '', elementIconBuf = null, gold = false }) {
  const h = 38;
  const slant = 14;
  const barColor = gold ? '#e59a2e' : '#4da1e6';
  const fillPat = gold ? 'url(#bh2-hatch-gold)' : 'url(#bh2-hatch-blue)';
  const titleColor = gold ? '#c97512' : '#eb9126';

  const poly = `${x + 5},${y} ${x + width},${y} ${x + width - slant},${y + h} ${x + 5},${y + h}`;
  const els = [
    `<polygon points="${poly}" fill="${fillPat}"/>`,
    `<rect x="${x}" y="${y}" width="5" height="${h}" fill="${barColor}"/>`,
    `<text x="${x + 16}" y="${y + 27}" fill="${titleColor}" font-family="${FONT_STACK}" font-size="22" font-weight="800">${escXml(title)}</text>`,
  ];

  const titleW = tokenVisualWidth(title, 22);
  let cursorX = x + 24 + titleW;

  if (elementIconBuf) {
    const b64 = elementIconBuf.toString('base64');
    els.push(`<image x="${cursorX.toFixed(1)}" y="${y + 7}" width="24" height="24" href="data:image/png;base64,${b64}"/>`);
    cursorX += 30;
  } else if (badgeText) {
    els.push(`<text x="${(x + width - slant - 12).toFixed(1)}" y="${y + 26}" text-anchor="end" fill="#7c8b9e" font-family="${FONT_STACK}" font-size="18" font-weight="700">${escXml(badgeText)}</text>`);
  }
  return els.join('\n  ');
}

function inferWeaponSubLabel(item) {
  const base = item.part || item.baseType || TYPE_LABELS[item.type] || item.type || '';
  if (item.part) return item.part;
  if (item.baseType === '喷雾') {
    const firstSkill = cleanSkillText(item.skills?.[0]?.maxLvDesc || item.skills?.[0]?.desc || '');
    if (/^激活时/.test(firstSkill)) return '喷雾-激活';
    if (/蓄力/.test(firstSkill)) return '喷雾-蓄力';
  }
  return base;
}

/**
 * 渲染多结果「装备查询」深色编号卡片（最多 30 条）
 */
export function renderCandidateListCard(candidates, { maxDisplay = 30, headerTitle = '装备查询' } = {}) {
  const items = candidates.slice(0, maxDisplay);
  const twoCols = items.length > 12;
  const W = twoCols ? 760 : 520;
  const PAD_X = 34;
  const rows = twoCols ? Math.ceil(items.length / 2) : items.length;
  const ROW_H = 42;
  const HEADER_H = 84;
  const FOOTER_H = 92;
  const H = HEADER_H + rows * ROW_H + FOOTER_H;
  const colW = twoCols ? (W - PAD_X * 2 - 24) / 2 : W - PAD_X * 2;

  const itemEls = items.map((item, idx) => {
    const col = twoCols ? Math.floor(idx / rows) : 0;
    const row = twoCols ? idx % rows : idx;
    const x = PAD_X + col * (colW + 24);
    const y = HEADER_H + row * ROW_H + 26;
    const label = `${idx + 1}. ${item.displayTitle || item.title}`;
    const maxChars = twoCols ? 14 : 19;
    const clipped = [...label].length > maxChars ? [...label].slice(0, maxChars - 1).join('') + '…' : label;
    return `<text x="${x}" y="${y}" fill="#61a8ff" font-family="${FONT_STACK}" font-size="24" font-weight="700">${escXml(clipped)}</text>`;
  });

  const headerFontSize = [...headerTitle].length > 11 ? 24 : 30;
  const fy = HEADER_H + rows * ROW_H + 30;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" rx="18" fill="#21232a"/>
  <text x="${PAD_X}" y="54" fill="#f3f5f9" font-family="${FONT_STACK}" font-size="${headerFontSize}" font-weight="800">${escXml(headerTitle)}</text>
  ${itemEls.join('\n  ')}
  <text x="${PAD_X}" y="${fy}" fill="#e2b361" font-family="${FONT_STACK}" font-size="21" font-weight="700">输入编号查询对应装备，1分钟内有效</text>
  <text x="${W - PAD_X}" y="${fy + 34}" text-anchor="end" fill="#cca052" font-family="${FONT_STACK}" font-size="19" font-weight="600">* 单次查询最多显示${maxDisplay}条</text>
</svg>`;

  return svgToPng(svg);
}

/**
 * 渲染原生游戏图鉴风「崩坏学园2 装备图鉴卡」PNG（紧凑 600px 宽）
 */
export function renderEquipDetailCard(
  item,
  {
    iconBuf = null,
    starBuf = null,
    seriesBuf = null,
    elementBufs = {},
    awakenMatBufs = [],
    posterArt = null,
  } = {},
) {
  const W = 600;
  const PAD = 34;
  const INNER_W = W - PAD * 2;
  const parts = [];

  // 1. 居中金色标题
  let y = 24;
  parts.push(
    `<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#eb9d34" font-family="${FONT_STACK}" font-size="28" font-weight="800">崩坏学园2 装备图鉴卡</text>`,
  );
  y += 46;

  // 2. 原生装备图标 + 系列徽标 + 名称 + 星级 + 等级类型 + 武器元素图标
  const ICON_SIZE = 114;
  parts.push(`<clipPath id="equip-icon-clip"><rect x="${PAD}" y="${y}" width="${ICON_SIZE}" height="${ICON_SIZE}" rx="16"/></clipPath>`);
  if (iconBuf) {
    const b64 = iconBuf.toString('base64');
    parts.push(
      `<image x="${PAD}" y="${y}" width="${ICON_SIZE}" height="${ICON_SIZE}" href="data:image/png;base64,${b64}" clip-path="url(#equip-icon-clip)" preserveAspectRatio="xMidYMid slice"/>`,
    );
    parts.push(`<rect x="${PAD}" y="${y}" width="${ICON_SIZE}" height="${ICON_SIZE}" rx="16" fill="none" stroke="#8a79a6" stroke-width="1.5" opacity="0.55"/>`);
  } else {
    const shortCh = escXml([...String(item.title || '?')][0] || '?');
    parts.push(`<rect x="${PAD}" y="${y}" width="${ICON_SIZE}" height="${ICON_SIZE}" rx="16" fill="#ebe7f3" stroke="#b9afd0" stroke-width="2"/>`);
    parts.push(`<text x="${PAD + ICON_SIZE / 2}" y="${y + ICON_SIZE / 2 + 14}" text-anchor="middle" fill="#786c92" font-family="${FONT_STACK}" font-size="42" font-weight="800">${shortCh}</text>`);
  }

  const tx = PAD + ICON_SIZE + 18;
  const seriesOffset = seriesBuf ? 34 : 0;
  const titleLines = wrapTextLines(item.title || '未知装备', 26, W - PAD - tx - seriesOffset);
  let ty = y + 28;

  if (seriesBuf) {
    const sb64 = seriesBuf.toString('base64');
    parts.push(`<image x="${tx}" y="${ty - 24}" width="28" height="28" href="data:image/png;base64,${sb64}"/>`);
  }
  titleLines.forEach((line, idx) => {
    const lx = idx === 0 ? tx + seriesOffset : tx;
    parts.push(`<text x="${lx}" y="${ty}" fill="#3a3a3a" font-family="${FONT_STACK}" font-size="26" font-weight="800">${escXml(line)}</text>`);
    ty += 34;
  });

  // 星级
  const rarity = Math.max(0, Math.min(7, Number(item.rarity) || 0));
  if (rarity > 0) {
    const starY = ty - 18;
    const starB64 = starBuf ? starBuf.toString('base64') : '';
    for (let i = 0; i < rarity; i++) {
      const sx = tx + 2 + i * 28;
      if (starB64) {
        parts.push(`<image x="${sx}" y="${starY}" width="24" height="24" href="data:image/png;base64,${starB64}"/>`);
      } else {
        parts.push(`<polygon points="${starPolygonPoints(sx + 12, starY + 12, 11)}" fill="#f7c531" stroke="#d48e15" stroke-width="1.6"/>`);
      }
    }
    ty += 26;
  }

  // LV.99 放置-炮台 + 武器属性小图标
  const subType = inferWeaponSubLabel(item);
  const lvTags = [];
  if (item.maxlv) lvTags.push(`LV.${item.maxlv}`);
  if (subType) lvTags.push(subType);
  if (!seriesBuf && item.seriesText && item.seriesText !== '无') lvTags.push(`${item.seriesText}系`);
  const itemDmg = item.damageType && item.damageType !== 'none' ? item.damageType : '';
  const itemElemBuf = itemDmg ? elementBufs[itemDmg] || null : null;

  if (lvTags.length) {
    const lvStr = lvTags.join('  ');
    parts.push(`<text x="${tx + 2}" y="${ty + 4}" fill="#e29b27" font-family="${FONT_STACK}" font-size="21" font-weight="800">${escXml(lvStr)}</text>`);
    if (itemElemBuf) {
      const ex = tx + 10 + tokenVisualWidth(lvStr, 21);
      parts.push(`<image x="${ex.toFixed(1)}" y="${ty - 16}" width="22" height="22" href="data:image/png;base64,${itemElemBuf.toString('base64')}"/>`);
    }
    ty += 16;
  }

  y = Math.max(y + ICON_SIZE, ty) + 12;

  // 3. 唯一装备/特性小字
  const note = cleanSkillText(item.desc).split('\n')[0].slice(0, 42);
  if (note) {
    parts.push(`<text x="${PAD}" y="${y + 16}" fill="#df8c24" font-family="${FONT_STACK}" font-size="18" font-weight="700">${escXml(note)}</text>`);
    y += 32;
  } else {
    y += 8;
  }

  // 4. 无框双列内联属性排版（含放置系「存在时间」「存在上限」与霰弹弹片）
  const isActiveSpray = subType === '喷雾-激活';
  const isDeployable = String(subType).startsWith('放置');
  const stats = [];
  if (item.cost) stats.push({ label: '负重', value: String(item.cost) });
  if (item.damageMaxLv && !isActiveSpray) {
    const pellets = Number(item.multiShootLineNum) > 1 ? `×${item.multiShootLineNum}` : '';
    stats.push({ label: '攻击力', value: `${item.damageMaxLv}${pellets}` });
  }
  if (item.hpMaxLv) stats.push({ label: '生命', value: String(item.hpMaxLv) });
  if (item.ammoMaxLv) stats.push({ label: '载弹', value: String(item.ammoMaxLv) });
  if (item.fireRateMaxLv) stats.push({ label: '攻速', value: `${item.fireRateMaxLv} / 秒` });
  if (item.countDownTimeMaxLv) {
    stats.push({
      label: isDeployable ? '存在时间' : '冷却',
      value: `${item.countDownTimeMaxLv} 秒`,
    });
  }
  if (Number(item.limitedNumber) > 0) {
    stats.push({ label: '存在上限', value: String(item.limitedNumber) });
  }
  if (item.type === 'weapon' && Number(item.criticalRate) > 0) {
    stats.push({ label: '暴击率', value: `${Math.round(Number(item.criticalRate) * 1000) / 10}%` });
  }

  if (stats.length) {
    y += 8;
    const colX = [PAD + 14, PAD + 258];
    stats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const sx = colX[col];
      const sy = y + row * 38 + 22;
      parts.push(
        `<text x="${sx}" y="${sy}" font-family="${FONT_STACK}" font-size="24" font-weight="800"><tspan fill="#575d63">${escXml(st.label)}</tspan><tspan dx="12" fill="#4f95c9">${escXml(st.value)}</tspan></text>`,
      );
    });
    y += Math.ceil(stats.length / 2) * 38 + 14;
  }

  // 5. 斜纹横幅技能区
  const skills = [];
  for (const s of item.skills || []) {
    const desc = cleanSkillText(s.maxLvDesc || s.desc);
    if (!desc) continue;
    const dt = s.damageType && s.damageType !== 'none' ? s.damageType : '';
    let petTag = '';
    if (s.type) {
      petTag = s.cooldown ? `${s.type} · CD ${s.cooldown}s` : String(s.type);
    }
    skills.push({
      title: String(s.title || '技能'),
      damageType: dt,
      badgeText: petTag || DAMAGE_LABELS[dt] || '',
      badgeColor: DAMAGE_COLORS[dt] || '',
      desc,
      gold: false,
    });
  }
  for (const ex of item.extraSkills || []) {
    const info = ex.info || ex;
    const desc = cleanSkillText(info.maxLvDesc || info.desc);
    if (!desc) continue;
    skills.push({
      title: String(info.title || '空想技能'),
      damageType: '',
      badgeText: ex.type ? `空想·${ex.type}` : '空想技能',
      desc,
      gold: true,
    });
  }

  const bannerW = Math.min(INNER_W, 456);
  for (const sk of skills) {
    y += 8;
    parts.push(
      buildSkillBannerSvg({
        x: PAD,
        y,
        width: bannerW,
        title: sk.title,
        badgeText: sk.badgeText,
        elementIconBuf: sk.damageType ? elementBufs[sk.damageType] || null : null,
        gold: sk.gold,
      }),
    );
    y += 50;

    const descLines = wrapTextLines(sk.desc, 21, INNER_W - 10);
    for (const line of descLines) {
      parts.push(
        `<text x="${PAD + 6}" y="${y + 18}" fill="#444950" font-family="${FONT_STACK}" font-size="21" font-weight="600">${highlightNumbersXml(line)}</text>`,
      );
      y += 32;
    }
    y += 6;
  }

  // 6. 觉醒素材图标行（如红豆年糕汤下方的 5 个共鸣材料图标）
  if (Array.isArray(awakenMatBufs) && awakenMatBufs.length > 0) {
    y += 14;
    const matSize = 72;
    const gap = 12;
    const totalW = awakenMatBufs.length * matSize + (awakenMatBufs.length - 1) * gap;
    const startX = (W - totalW) / 2;
    awakenMatBufs.forEach((mBuf, idx) => {
      const mx = startX + idx * (matSize + gap);
      const clipId = `mat-clip-${idx}`;
      parts.push(`<clipPath id="${clipId}"><rect x="${mx.toFixed(1)}" y="${y}" width="${matSize}" height="${matSize}" rx="10"/></clipPath>`);
      parts.push(
        `<image x="${mx.toFixed(1)}" y="${y}" width="${matSize}" height="${matSize}" href="data:image/png;base64,${mBuf.toString('base64')}" clip-path="url(#${clipId})"/>`,
      );
    });
    y += matSize + 18;
  }

  // 7. 看板娘 / 觉醒立绘档案与高清立绘大图（如「无色辉火·红豆年糕汤」）
  if (posterArt?.poster) {
    const p = posterArt.poster;
    const hasMeta = p.name || p.desc || p.height || p.weight || p.threesize || p.birthday || p.hobby;
    if (hasMeta || posterArt.buf) {
      y += 10;
      if (p.name) {
        parts.push(
          `<text x="${PAD}" y="${y + 22}" fill="#e29325" font-family="${FONT_STACK}" font-size="23" font-weight="800">${escXml(p.name)}</text>`,
        );
        y += 34;
      }

      const traits = [];
      if (p.height) traits.push(`身高：${p.height}`);
      if (p.weight) traits.push(`体重：${p.weight}`);
      if (p.threesize) traits.push(`三围：${p.threesize}`);
      if (p.birthday) traits.push(`生日：${p.birthday}`);
      if (p.hobby) traits.push(`爱好：${p.hobby}`);

      if (traits.length > 0) {
        const tColX = [PAD + 18, PAD + 230];
        traits.forEach((tr, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          parts.push(
            `<text x="${tColX[col]}" y="${y + row * 28 + 18}" fill="#4593d1" font-family="${FONT_STACK}" font-size="18" font-weight="700">${escXml(tr)}</text>`,
          );
        });
        y += Math.ceil(traits.length / 2) * 28 + 8;
      }

      const story = cleanSkillText(p.desc);
      if (story) {
        const storyLines = wrapTextLines(story, 17, INNER_W - 4);
        for (const sLine of storyLines) {
          parts.push(
            `<text x="${PAD + 2}" y="${y + 16}" fill="#6e737a" font-family="${FONT_STACK}" font-size="17" font-weight="600">${escXml(sLine)}</text>`,
          );
          y += 25;
        }
        y += 10;
      }

      if (posterArt.buf && posterArt.size) {
        y += 8;
        const maxArtW = INNER_W - 20;
        const maxArtH = 620;
        const scale = Math.min(maxArtW / posterArt.size.width, maxArtH / posterArt.size.height, 1);
        const drawW = Math.round(posterArt.size.width * scale);
        const drawH = Math.round(posterArt.size.height * scale);
        const drawX = Math.round((W - drawW) / 2);
        parts.push(
          `<image x="${drawX}" y="${y}" width="${drawW}" height="${drawH}" href="data:image/png;base64,${posterArt.buf.toString('base64')}" preserveAspectRatio="xMidYMid meet"/>`,
        );
        y += drawH + 10;
      }
    }
  }

  y += 20;
  const H = y;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${buildBh2CanvasDefsAndBg(W, H)}
  ${parts.join('\n  ')}
</svg>`;

  return svgToPng(svg);
}

/**
 * 渲染装备祈愿 UP 历史记录卡（统一崩坏2图鉴底纹风格，680px 紧凑版）
 */
export function renderUpHistoryCard({ title, totalCount, daysAgoText, records = [] }) {
  const W = 680;
  const PAD = 34;
  const INNER = W - PAD * 2;
  const parts = [];
  let y = 24;

  parts.push(`<text x="${W / 2}" y="${y + 26}" text-anchor="middle" fill="#eb9d34" font-family="${FONT_STACK}" font-size="28" font-weight="800">崩坏学园2 祈愿 UP 记录</text>`);
  y += 46;

  parts.push(
    buildSkillBannerSvg({
      x: PAD,
      y,
      width: INNER,
      title: `${title}（共 ${totalCount} 次）`,
      badgeText: daysAgoText || '',
    }),
  );
  y += 50;

  parts.push(`<text x="${PAD + 10}" y="${y + 20}" fill="#6e7785" font-family="${FONT_STACK}" font-size="19" font-weight="700">祈愿池</text>`);
  parts.push(`<text x="${PAD + 132}" y="${y + 20}" fill="#6e7785" font-family="${FONT_STACK}" font-size="19" font-weight="700">UP 日期</text>`);
  parts.push(`<text x="${PAD + 404}" y="${y + 20}" fill="#6e7785" font-family="${FONT_STACK}" font-size="19" font-weight="700">同期装备</text>`);
  parts.push(`<line x1="${PAD}" y1="${y + 28}" x2="${W - PAD}" y2="${y + 28}" stroke="#dcd8ce" stroke-width="1.5"/>`);
  y += 34;

  const POOL_COLOR = {
    high: '#d97a16',
    custom: '#8a4fd6',
    special: '#d9487f',
    pet: '#3a92d8',
  };

  records.forEach((r, idx) => {
    if (idx > 0) {
      parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="#eeeae0" stroke-width="1"/>`);
    }
    const pColor = POOL_COLOR[r.poolCode] || '#3a92d8';
    parts.push(`<text x="${PAD + 10}" y="${y + 28}" fill="${pColor}" font-family="${FONT_STACK}" font-size="20" font-weight="800">${escXml(r.poolLabel)}</text>`);
    parts.push(`<text x="${PAD + 132}" y="${y + 28}" fill="#3f454d" font-family="${FONT_STACK}" font-size="19" font-weight="600">${escXml(`${r.startDate} ~ ${r.endDate}`)}</text>`);
    const matesStr = (r.mates || []).join('、');
    const clippedMates = [...matesStr].length > 11 ? [...matesStr].slice(0, 10).join('') + '…' : matesStr || '-';
    parts.push(`<text x="${PAD + 404}" y="${y + 28}" fill="#6a717a" font-family="${FONT_STACK}" font-size="19" font-weight="500">${escXml(clippedMates)}</text>`);
    y += 40;
  });

  y += 18;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">
  ${buildBh2CanvasDefsAndBg(W, y)}
  ${parts.join('\n  ')}
</svg>`;
  return svgToPng(svg);
}
