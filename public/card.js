// 装备图鉴卡：用 canvas 在本地画一张可分享的 PNG（宽 1080，适合发 QQ/微信）
const W = 1080;
const PAD = 64;
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif';
const C = {
  bg: '#f6f7fc',
  card: '#ffffff',
  text: '#1d2130',
  muted: '#727a8f',
  border: '#e3e6f0',
  accent: '#4d5bd6',
  accentSoft: '#eceefc',
  num: '#2f8fe0',
  note: '#e0861a',
  star: '#f5b324',
  starEdge: '#d98e0b',
};
const RARITY_RING = { 1: '#a7adbb', 2: '#7fbf8e', 3: '#5aa6e0', 4: '#a678e6', 5: '#f0a63a', 6: '#ef6b5b', 7: '#e5487f' };
const NO_LINE_START = new Set('，。；：、！？）)%」』,.;:!?'.split(''));
const NUM_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)]*\))?%?/g;

function font(size, weight = 400) {
  return `${weight} ${size}px ${FONT}`;
}

function cleanSkillText(text) {
  return String(text ?? '')
    .replace(/#!ALB\([^)]*\)/g, '')
    .replace(/#n/g, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

// 把一段文字拆成 [{text, color}]，数字和括号里的满破值高亮
function richSegments(text, base = C.text) {
  const segs = [];
  let last = 0;
  for (const m of text.matchAll(NUM_RE)) {
    if (m.index > last) segs.push({ text: text.slice(last, m.index), color: base });
    segs.push({ text: m[0], color: C.num });
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ text: text.slice(last), color: base });
  return segs;
}

// 中文按字折行，避免标点出现在行首
function layoutRich(ctx, segs, maxWidth) {
  const chars = segs.flatMap(seg => [...seg.text].map(ch => ({ ch, color: seg.color })));
  const lines = [];
  let line = [];
  let width = 0;
  for (const c of chars) {
    if (c.ch === '\n') {
      lines.push(line);
      line = [];
      width = 0;
      continue;
    }
    const w = ctx.measureText(c.ch).width;
    if (width + w > maxWidth && line.length && !NO_LINE_START.has(c.ch)) {
      lines.push(line);
      line = [];
      width = 0;
    }
    line.push({ ...c, w });
    width += w;
  }
  if (line.length) lines.push(line);
  return lines;
}

function drawRichLines(ctx, lines, x, y, lineHeight) {
  for (const line of lines) {
    let cx = x;
    for (const c of line) {
      ctx.fillStyle = c.color;
      ctx.fillText(c.ch, cx, y);
      cx += c.w;
    }
    y += lineHeight;
  }
  return y;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStar(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.46 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = C.star;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = C.starEdge;
  ctx.stroke();
}

function loadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// 画一遍或只量高度：draw=false 时返回总高度
function paint(ctx, data, draw) {
  const { item, icon, chips, stats, skills, note, footer, art } = data;
  let y = PAD;

  // 抬头
  ctx.font = font(30, 600);
  ctx.textBaseline = 'top';
  if (draw) {
    ctx.fillStyle = C.accent;
    ctx.fillText('崩坏学园2 · 装备图鉴卡', PAD, y);
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'right';
    ctx.fillText(`No.${item.id}`, W - PAD, y);
    ctx.textAlign = 'left';
  }
  y += 62;

  // 头部：图标 + 名称/星级/标签
  const iconSize = 210;
  const ring = RARITY_RING[item.rarity] || C.border;
  if (draw) {
    roundRect(ctx, PAD, y, iconSize, iconSize, 28);
    ctx.fillStyle = C.accentSoft;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = ring;
    ctx.stroke();
    if (icon) {
      const s = iconSize * 0.86;
      ctx.drawImage(icon, PAD + (iconSize - s) / 2, y + (iconSize - s) / 2, s, s);
    }
  }
  const tx = PAD + iconSize + 40;
  const tw = W - PAD - tx;
  ctx.font = font(56, 700);
  const nameLines = layoutRich(ctx, [{ text: item.title, color: C.text }], tw);
  let ty = y + 4;
  if (draw) drawRichLines(ctx, nameLines, tx, ty, 68);
  ty += nameLines.length * 68 + 6;
  if (draw) for (let i = 0; i < item.rarity; i++) drawStar(ctx, tx + 24 + i * 54, ty + 22, 22);
  ty += 62;
  // 标签
  ctx.font = font(28, 600);
  let cx = tx;
  for (const chip of chips) {
    const w = ctx.measureText(chip.text).width + 32;
    if (cx + w > W - PAD) {
      cx = tx;
      ty += 54;
    }
    if (draw) {
      roundRect(ctx, cx, ty, w, 44, 22);
      ctx.fillStyle = chip.strong ? C.accent : C.accentSoft;
      ctx.fill();
      ctx.fillStyle = chip.strong ? '#fff' : C.accent;
      ctx.fillText(chip.text, cx + 16, ty + 8);
    }
    cx += w + 12;
  }
  ty += 44;
  y = Math.max(y + iconSize, ty) + 28;

  // 备注（唯一装备等）
  if (note) {
    ctx.font = font(32, 600);
    const lines = layoutRich(ctx, [{ text: note, color: C.note }], W - PAD * 2);
    if (draw) drawRichLines(ctx, lines, PAD, y, 46);
    y += lines.length * 46 + 18;
  }

  // 数值格
  if (stats.length) {
    const gap = 14;
    const cols = Math.min(stats.length, 6);
    const cw = (W - PAD * 2 - gap * (cols - 1)) / cols;
    stats.forEach((st, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const sx = PAD + col * (cw + gap);
      const sy = y + row * (118 + gap);
      if (!draw) return;
      roundRect(ctx, sx, sy, cw, 118, 18);
      ctx.fillStyle = C.bg;
      ctx.fill();
      ctx.fillStyle = C.muted;
      ctx.font = font(26, 500);
      ctx.fillText(st.label, sx + 22, sy + 18);
      ctx.fillStyle = C.text;
      ctx.font = font(42, 700);
      ctx.fillText(st.value, sx + 22, sy + 56);
    });
    y += Math.ceil(stats.length / cols) * (118 + gap) + 16;
  }

  // 技能
  for (const skill of skills) {
    y += 14;
    if (draw) {
      roundRect(ctx, PAD, y, W - PAD * 2, 72, 14);
      ctx.fillStyle = C.accentSoft;
      ctx.fill();
      ctx.fillStyle = C.accent;
      roundRect(ctx, PAD, y, 10, 72, 5);
      ctx.fill();
      ctx.font = font(38, 700);
      ctx.fillText(skill.title, PAD + 30, y + 15);
      if (skill.tag) {
        ctx.font = font(26, 600);
        ctx.fillStyle = C.muted;
        ctx.textAlign = 'right';
        ctx.fillText(skill.tag, W - PAD - 24, y + 23);
        ctx.textAlign = 'left';
      }
    }
    y += 92;
    ctx.font = font(36, 500);
    const lines = layoutRich(ctx, richSegments(skill.text), W - PAD * 2 - 8);
    if (draw) drawRichLines(ctx, lines, PAD + 4, y, 54);
    y += lines.length * 54 + 10;
  }

  // 立绘（有才画）
  if (art) {
    y += 14;
    if (draw) {
      roundRect(ctx, PAD, y, W - PAD * 2, 72, 14);
      ctx.fillStyle = C.accentSoft;
      ctx.fill();
      ctx.fillStyle = C.accent;
      roundRect(ctx, PAD, y, 10, 72, 5);
      ctx.fill();
      ctx.font = font(38, 700);
      ctx.fillText(art.name ? `立绘 · ${art.name}` : '立绘', PAD + 30, y + 15);
    }
    y += 92;
    if (art.desc) {
      ctx.font = font(30, 400);
      const lines = layoutRich(ctx, [{ text: art.desc, color: C.muted }], W - PAD * 2 - 8);
      if (draw) drawRichLines(ctx, lines, PAD + 4, y, 46);
      y += lines.length * 46 + 16;
    }
    const boxW = W - PAD * 2;
    const scale = Math.min(boxW / art.img.width, 1300 / art.img.height);
    const iw = art.img.width * scale;
    const ih = art.img.height * scale;
    if (draw) {
      ctx.save();
      roundRect(ctx, PAD, y, boxW, ih, 24);
      const grad = ctx.createLinearGradient(0, y, 0, y + ih);
      grad.addColorStop(0, '#eef0fb');
      grad.addColorStop(1, '#f8f4fb');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      ctx.drawImage(art.img, PAD + (boxW - iw) / 2, y, iw, ih);
      ctx.restore();
    }
    y += ih + 10;
  }

  // 页脚
  y += 26;
  if (draw) {
    ctx.fillStyle = C.border;
    ctx.fillRect(PAD, y, W - PAD * 2, 2);
  }
  y += 26;
  ctx.font = font(26, 500);
  if (draw) {
    ctx.fillStyle = C.muted;
    ctx.fillText(footer.left, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(footer.right, W - PAD, y);
    ctx.textAlign = 'left';
  }
  y += 36 + PAD - 10;
  return y;
}

/**
 * @param item 归一化后的装备
 * @param opts { iconUrl, typeLabel, damageLabel, stats: [{label, value}], version }
 */
export async function drawEquipCard(item, opts) {
  const [icon, artImg] = await Promise.all([loadImage(opts.iconUrl), loadImage(opts.art?.url)]);
  const chips = [
    { text: `Lv.${item.maxlv || '—'}`, strong: true },
    opts.typeLabel && { text: opts.typeLabel },
    item.baseType && { text: item.baseType },
    item.seriesText && item.seriesText !== '无' && { text: `${item.seriesText}系` },
    opts.damageLabel && { text: opts.damageLabel },
  ].filter(Boolean);
  const skills = item.skills
    .map(s => ({
      title: String(s.title || '技能'),
      text: cleanSkillText(s.maxLvDesc || s.desc),
      tag: opts.damageLabelOf?.(s.damageType) || '',
    }))
    .filter(s => s.text);
  const note = cleanSkillText(item.desc).split('\n')[0].slice(0, 60);
  const data = {
    item,
    icon,
    chips,
    stats: opts.stats || [],
    skills,
    note,
    art: artImg ? { img: artImg, name: opts.art.name || '', desc: cleanSkillText(opts.art.desc).replace(/\n+/g, ' ') } : null,
    footer: {
      left: '技能为满级满破数值 · 仅供参考，以正式服为准',
      right: `崩坏学园2 工具${opts.version ? ` · v${opts.version}` : ''}`,
    },
  };
  await document.fonts?.ready;
  const probe = document.createElement('canvas').getContext('2d');
  const height = Math.ceil(paint(probe, data, false));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.card;
  ctx.fillRect(0, 0, W, height);
  // 顶部一条强调色，底部浅色收尾
  ctx.fillStyle = C.accent;
  ctx.fillRect(0, 0, W, 10);
  paint(ctx, data, true);
  return canvas;
}
