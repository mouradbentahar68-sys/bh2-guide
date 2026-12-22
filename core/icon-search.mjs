import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * 纯 Node.js 零依赖 8-bit PNG 解码器（支持 RGB / RGBA / Grayscale / Grayscale+Alpha / Palette+tRNS）。
 * 透明通道与 scripts/build-icon-vectors.py 保持一致，统一叠加在纯黑底色 (0, 0, 0) 上。
 */
export function decodePngToRgb(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) break;
    const chunk = buf.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
      if (bitDepth !== 8 || interlace !== 0 || width <= 0 || height <= 0 || width > 4096 || height > 4096) {
        return null;
      }
    } else if (type === 'PLTE') {
      palette = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idatChunks.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height || idatChunks.length === 0) return null;
  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = channelsByType[colorType];
  if (!bpp) return null;
  if (colorType === 3 && !palette) return null;

  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return null;
  }

  const stride = width * bpp;
  if (raw.length < height * (1 + stride)) return null;

  const currRow = new Uint8Array(stride);
  const prevRow = new Uint8Array(stride);
  const rgb = new Uint8Array(width * height * 3);

  let srcPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[srcPos++];
    for (let i = 0; i < stride; i++) {
      const x = raw[srcPos++];
      const left = i >= bpp ? currRow[i - bpp] : 0;
      const up = prevRow[i];
      const upLeft = i >= bpp ? prevRow[i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + left) & 0xff;
      else if (filter === 2) val = (x + up) & 0xff;
      else if (filter === 3) val = (x + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(left, up, upLeft)) & 0xff;
      currRow[i] = val;
    }

    let dst = (y * width) * 3;
    for (let x = 0; x < width; x++) {
      const p = x * bpp;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      if (colorType === 6) {
        r = currRow[p];
        g = currRow[p + 1];
        b = currRow[p + 2];
        a = currRow[p + 3];
      } else if (colorType === 2) {
        r = currRow[p];
        g = currRow[p + 1];
        b = currRow[p + 2];
      } else if (colorType === 3) {
        const idx = currRow[p];
        const pi = idx * 3;
        if (pi + 2 < palette.length) {
          r = palette[pi];
          g = palette[pi + 1];
          b = palette[pi + 2];
        }
        if (trns && idx < trns.length) a = trns[idx];
      } else if (colorType === 4) {
        r = g = b = currRow[p];
        a = currRow[p + 1];
      } else if (colorType === 0) {
        r = g = b = currRow[p];
      }

      if (a === 255) {
        rgb[dst] = r;
        rgb[dst + 1] = g;
        rgb[dst + 2] = b;
      } else if (a > 0) {
        rgb[dst] = Math.round((r * a) / 255);
        rgb[dst + 1] = Math.round((g * a) / 255);
        rgb[dst + 2] = Math.round((b * a) / 255);
      }
      dst += 3;
    }

    prevRow.set(currRow);
  }

  return { width, height, rgb };
}

/**
 * 将任意图片 Buffer（PNG / JPEG / WebP / GIF 等）解码为 { width, height, rgb }。
 * 优先走纯 JS PNG 解码；非标准 PNG 或 JPG/WebP 自动调用系统 sips（macOS）或 Python Pillow 转码。
 */
export function decodeImageBufferToRgb(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;

  const direct = decodePngToRgb(buf);
  if (direct) return direct;

  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tmpIn = path.join(os.tmpdir(), `bh2-isearch-in-${stamp}`);
  const tmpOut = path.join(os.tmpdir(), `bh2-isearch-out-${stamp}.png`);

  try {
    fs.writeFileSync(tmpIn, buf);

    if (process.platform === 'darwin') {
      try {
        execFileSync('sips', ['-s', 'format', 'png', tmpIn, '--out', tmpOut], {
          stdio: 'ignore',
          timeout: 8000,
        });
        if (fs.existsSync(tmpOut)) {
          const converted = decodePngToRgb(fs.readFileSync(tmpOut));
          if (converted) return converted;
        }
      } catch {}
    }

    for (const pyBin of ['/usr/local/bin/python3', 'python3']) {
      try {
        execFileSync(
          pyBin,
          [
            '-c',
            'import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert("RGBA"); bg=Image.new("RGB", im.size, (0,0,0)); bg.paste(im, mask=im.getchannel("A")); bg.save(sys.argv[2], "PNG")',
            tmpIn,
            tmpOut,
          ],
          { stdio: 'ignore', timeout: 8000 },
        );
        if (fs.existsSync(tmpOut)) {
          const converted = decodePngToRgb(fs.readFileSync(tmpOut));
          if (converted) return converted;
        }
      } catch {}
    }
  } finally {
    try { fs.rmSync(tmpIn, { force: true }); } catch {}
    try { fs.rmSync(tmpOut, { force: true }); } catch {}
  }

  return null;
}

/**
 * 与 scripts/build-icon-vectors.py 的 Image.Resampling.BOX 严格对齐的 9x8 面积平均采样。
 * 同时返回 72 维灰度向量 gray 与 216 维颜色向量 rgb9x8。
 */
export function sampleBox9x8(decoded, sx, sy, sw, sh) {
  const { width, height, rgb } = decoded;
  const gray = new Uint8Array(72);
  const color = new Uint8Array(216);

  const clampX = v => Math.max(0, Math.min(width, v));
  const clampY = v => Math.max(0, Math.min(height, v));

  let idx = 0;
  for (let gy = 0; gy < 8; gy++) {
    const y0 = clampY(sy + (gy * sh) / 8);
    const y1 = clampY(sy + ((gy + 1) * sh) / 8);
    const iyStart = Math.floor(y0);
    const iyEnd = Math.min(height - 1, Math.ceil(y1) - 1);

    for (let gx = 0; gx < 9; gx++) {
      const x0 = clampX(sx + (gx * sw) / 9);
      const x1 = clampX(sx + ((gx + 1) * sw) / 9);
      const ixStart = Math.floor(x0);
      const ixEnd = Math.min(width - 1, Math.ceil(x1) - 1);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let totalW = 0;

      for (let iy = iyStart; iy <= iyEnd; iy++) {
        const wy = Math.min(iy + 1, y1) - Math.max(iy, y0);
        if (wy <= 0) continue;
        const rowBase = iy * width;
        for (let ix = ixStart; ix <= ixEnd; ix++) {
          const wx = Math.min(ix + 1, x1) - Math.max(ix, x0);
          if (wx <= 0) continue;
          const w = wx * wy;
          const p = (rowBase + ix) * 3;
          sumR += rgb[p] * w;
          sumG += rgb[p + 1] * w;
          sumB += rgb[p + 2] * w;
          totalW += w;
        }
      }

      const r = totalW > 0 ? Math.round(sumR / totalW) : 0;
      const g = totalW > 0 ? Math.round(sumG / totalW) : 0;
      const b = totalW > 0 ? Math.round(sumB / totalW) : 0;

      color[idx * 3] = r;
      color[idx * 3 + 1] = g;
      color[idx * 3 + 2] = b;
      gray[idx] = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
      idx++;
    }
  }

  return { gray, color };
}

/**
 * 提取单张完整图标中心 80% 的 9x8 指纹
 */
export function extractCentralIconFingerprint(decoded) {
  const { width, height } = decoded;
  return sampleBox9x8(decoded, width * 0.1, height * 0.1, width * 0.8, height * 0.8);
}

/**
 * 针对群友随手截屏（可能非 1:1 正方形、或四周留有背景边距/角标边框）生成多尺度候选方框
 */
function buildCandidateWindows(width, height) {
  const boxes = [];
  const seen = new Set();
  const pushBox = (x, y, side, penalty = 0) => {
    if (side < 12) return;
    const cx = Math.max(0, Math.min(width - side, x));
    const cy = Math.max(0, Math.min(height - side, y));
    const key = `${Math.round(cx)}:${Math.round(cy)}:${Math.round(side)}`;
    if (seen.has(key)) return;
    seen.add(key);
    boxes.push({ x: cx, y: cy, w: side, h: side, penalty });
  };

  const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height));
  // 若本身接近正方形，保留原始全图窗口作为零惩罚首选项
  if (ratio <= 1.18) {
    boxes.push({ x: 0, y: 0, w: width, h: height, penalty: 0 });
  }

  const minSide = Math.min(width, height);
  // 沿长边滑动提取正方形窗口（兼容长方形局部截图）
  const steps = ratio > 1.18 ? 5 : 1;
  for (let s = 0; s < steps; s++) {
    const t = steps === 1 ? 0.5 : s / (steps - 1);
    const bx = (width - minSide) * t;
    const by = (height - minSide) * t;
    pushBox(bx, by, minSide, Math.abs(t - 0.5) * 120);
  }

  // 多尺度内缩窗口（兼容截图四周多截了一圈底色或工坊优先级粗框）
  const cx0 = (width - minSide) / 2;
  const cy0 = (height - minSide) / 2;
  for (const scale of [0.92, 0.84, 0.76, 0.68]) {
    const sub = minSide * scale;
    const pad = (minSide - sub) / 2;
    const scalePenalty = (1 - scale) * 450;
    pushBox(cx0 + pad, cy0 + pad, sub, scalePenalty);
    for (const [dx, dy] of [[-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]]) {
      pushBox(cx0 + pad + pad * dx, cy0 + pad + pad * dy, sub, scalePenalty + 90);
    }
  }

  return boxes;
}

function computeGrayDistance(a, b) {
  let rawSq = 0;
  let sumDiff = 0;
  for (let i = 0; i < 72; i++) {
    const d = a[i] - b[i];
    rawSq += d * d;
    sumDiff += d;
  }
  // 结合原始 L2 与去均值 L2（减弱手机夜间模式/截图亮度偏移影响）
  const meanShiftSq = (sumDiff * sumDiff) / 72;
  const zeroMeanSq = Math.max(0, rawSq - meanShiftSq);
  return rawSq * 0.45 + zeroMeanSq * 0.55;
}

function computeColorDistance(aColor, bColor) {
  let rawSq = 0;
  for (let i = 0; i < 216; i++) {
    const d = aColor[i] - bColor[i];
    rawSq += d * d;
  }
  return rawSq / 3;
}

export function isImageSearchTrigger(rawText) {
  const t = String(rawText || '').trim().replace(/^[/#]\s*/, '');
  return /^(?:识图|以图搜图|以图搜装备|搜图|查图|识装备|搜装备图|这是什么装备)[?？!！~～]*$/.test(t);
}

export function createIconSearchService({ root, equipService }) {
  const publicVectorFile = path.join(root, 'public', 'data', 'icon-vectors.json');
  const cachedVectorFile = path.join(root, 'cache', 'icon-vectors.json');
  const iconDir = path.join(root, 'public', 'icons', 'equips');

  let grayIndex = null; // Array<{ key: string, gray: Uint8Array }>
  const indexedKeys = new Set();
  let lastIconDirMtimeMs = -1;
  const colorCache = new Map(); // imgKey -> Uint8Array(216) | null

  function decodeBase64Vec(b64) {
    const buf = Buffer.from(b64, 'base64');
    if (buf.length !== 72) return null;
    return new Uint8Array(buf.buffer, buf.byteOffset, 72);
  }

  function syncNewIconsFromDir(entries) {
    if (!fs.existsSync(iconDir)) return false;
    let stat;
    try {
      stat = fs.statSync(iconDir);
    } catch {
      return false;
    }
    if (stat.mtimeMs === lastIconDirMtimeMs && entries.length > 0) return false;
    lastIconDirMtimeMs = stat.mtimeMs;

    let added = false;
    const files = fs.readdirSync(iconDir).filter(f => f.endsWith('.png')).sort();
    for (const f of files) {
      const key = path.basename(f, '.png');
      if (indexedKeys.has(key)) continue;
      try {
        const decoded = decodeImageBufferToRgb(fs.readFileSync(path.join(iconDir, f)));
        if (!decoded) continue;
        const { gray, color } = extractCentralIconFingerprint(decoded);
        colorCache.set(key, color);
        indexedKeys.add(key);
        entries.push({ key, gray });
        added = true;
      } catch {}
    }
    return added;
  }

  function ensureGrayIndex() {
    if (!grayIndex) {
      const entries = [];
      for (const vf of [publicVectorFile, cachedVectorFile]) {
        if (fs.existsSync(vf)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(vf, 'utf8'));
            for (const [key, b64] of Object.entries(parsed)) {
              if (indexedKeys.has(key)) continue;
              const vec = decodeBase64Vec(b64);
              if (vec) {
                indexedKeys.add(key);
                entries.push({ key, gray: vec });
              }
            }
            if (entries.length > 0) break;
          } catch {}
        }
      }
      grayIndex = entries;
    }

    // 自动增量索引 public/icons/equips 下新增但尚未写入 icon-vectors.json 的新版本图标
    const added = syncNewIconsFromDir(grayIndex);
    if (added && grayIndex.length > 0) {
      try {
        const dump = {};
        for (const e of grayIndex) {
          dump[e.key] = Buffer.from(e.gray).toString('base64');
        }
        fs.mkdirSync(path.dirname(cachedVectorFile), { recursive: true });
        fs.writeFileSync(cachedVectorFile, JSON.stringify(dump), 'utf8');
      } catch {}
    }

    return grayIndex;
  }

  function loadIconColorVec(imgKey) {
    if (colorCache.has(imgKey)) return colorCache.get(imgKey);
    const f = path.join(iconDir, `${imgKey}.png`);
    if (!fs.existsSync(f)) {
      colorCache.set(imgKey, null);
      return null;
    }
    try {
      const decoded = decodeImageBufferToRgb(fs.readFileSync(f));
      if (!decoded) {
        colorCache.set(imgKey, null);
        return null;
      }
      const { color } = extractCentralIconFingerprint(decoded);
      colorCache.set(imgKey, color);
      return color;
    } catch {
      colorCache.set(imgKey, null);
      return null;
    }
  }

  /**
   * 输入截图 Buffer，返回按视觉相似度排序的装备候选与置信度
   */
  function searchByImageBuffer(imageBuf, { limit = 8 } = {}) {
    const index = ensureGrayIndex();
    if (!index.length) {
      return { ok: false, reason: 'no_index', matches: [] };
    }

    const decoded = decodeImageBufferToRgb(imageBuf);
    if (!decoded || decoded.width < 12 || decoded.height < 12) {
      return { ok: false, reason: 'decode_failed', matches: [] };
    }

    const ratio = Math.max(decoded.width, decoded.height) / Math.max(1, Math.min(decoded.width, decoded.height));
    if (ratio > 3.2) {
      return { ok: false, reason: 'too_wide', matches: [] };
    }

    const windows = buildCandidateWindows(decoded.width, decoded.height).map(box => {
      const fp = sampleBox9x8(
        decoded,
        box.x + box.w * 0.1,
        box.y + box.h * 0.1,
        box.w * 0.8,
        box.h * 0.8,
      );
      return { ...box, ...fp };
    });

    // 第一阶段：全库 4000+ 图标做灰度多窗口快速粗排，取前 28 个候选图标 key
    const bestByKey = [];
    for (const entry of index) {
      let bestGrayDist = Infinity;
      let bestWinIdx = 0;
      for (let wi = 0; wi < windows.length; wi++) {
        const d = computeGrayDistance(windows[wi].gray, entry.gray) + windows[wi].penalty;
        if (d < bestGrayDist) {
          bestGrayDist = d;
          bestWinIdx = wi;
        }
      }
      bestByKey.push({ key: entry.key, grayDist: bestGrayDist, winIdx: bestWinIdx });
    }
    bestByKey.sort((a, b) => a.grayDist - b.grayDist);
    const shortlist = bestByKey.slice(0, 28);

    // 第二阶段：利用本地原图标 PNG 的 9x8x3 RGB 颜色特征精排（区分同模具不同配色的双生图标，如红/蓝宝石）
    for (const cand of shortlist) {
      const iconColor = loadIconColorVec(cand.key);
      if (iconColor) {
        let bestColorDist = Infinity;
        for (let wi = 0; wi < windows.length; wi++) {
          const cd = computeColorDistance(windows[wi].color, iconColor) + windows[wi].penalty;
          if (cd < bestColorDist) bestColorDist = cd;
        }
        cand.finalDist = cand.grayDist * 0.35 + bestColorDist * 0.65;
      } else {
        cand.finalDist = cand.grayDist;
      }
    }
    shortlist.sort((a, b) => a.finalDist - b.finalDist);

    const catalog = equipService.getCatalog ? equipService.getCatalog() : [];
    const byImgKey = new Map();
    for (const item of catalog) {
      if (!item.imgKey) continue;
      if (!byImgKey.has(item.imgKey)) byImgKey.set(item.imgKey, []);
      byImgKey.get(item.imgKey).push(item);
    }

    const matches = [];
    for (const cand of shortlist) {
      const items = byImgKey.get(cand.key);
      if (!items || !items.length) continue;
      const sortedItems = [...items].sort(
        (a, b) => (Number(b.rarity) || 0) - (Number(a.rarity) || 0) || (Number(b.id) || 0) - (Number(a.id) || 0),
      );
      for (const item of sortedItems) {
        matches.push({
          item,
          imgKey: cand.key,
          distance: cand.finalDist,
        });
        if (matches.length >= limit) break;
      }
      if (matches.length >= limit) break;
    }

    if (matches.length === 0) {
      return { ok: false, reason: 'no_match', matches: [] };
    }

    const topDist = matches[0].distance;
    const secondDiffKey = matches.find(m => m.imgKey !== matches[0].imgKey);
    const secondDist = secondDiffKey ? secondDiffKey.distance : Infinity;
    const sameIconCount = matches.filter(m => m.imgKey === matches[0].imgKey).length;

    // 高置信直出判定：距离足够小、唯一装备对应此图标、且与第二名图标拉开明显差距
    const confidentSingle =
      sameIconCount === 1 &&
      topDist <= 6500 &&
      (secondDist - topDist >= 1800 || secondDist >= topDist * 1.55);

    return {
      ok: true,
      confidentSingle,
      topDistance: topDist,
      matches,
    };
  }

  return {
    searchByImageBuffer,
  };
}
