// Training-room HUD recognition for Honkai Gakuen 2 (macOS Apple Vision backend).
// Performs two-pass anchor-guided ROI OCR so it adapts across arbitrary Android/iOS resolutions.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SWIFT_SRC = path.join(REPO_ROOT, 'tools/ocr/vision-json.swift');
const VISION_BIN = path.join(REPO_ROOT, 'cache/vision-json');

export function ensureVisionBinary(opts = {}) {
  const src = opts.swiftSrc || SWIFT_SRC;
  const bin = opts.binaryPath || VISION_BIN;
  if (process.platform !== 'darwin') {
    throw new Error('Apple Vision OCR 仅支持 macOS；当前系统：' + process.platform);
  }
  if (!existsSync(src)) {
    throw new Error('缺少 Vision OCR 源码文件：' + src);
  }
  let needBuild = !existsSync(bin);
  if (!needBuild) {
    const srcMtime = statSync(src).mtimeMs;
    const binMtime = statSync(bin).mtimeMs;
    if (srcMtime > binMtime) needBuild = true;
  }
  if (needBuild) {
    mkdirSync(path.dirname(bin), { recursive: true });
    execFileSync('swiftc', ['-O', src, '-o', bin], { stdio: ['ignore', 'pipe', 'pipe'] });
  }
  return bin;
}

export function runVisionBatch(jobs, opts = {}) {
  if (!Array.isArray(jobs) || jobs.length === 0) return [];
  const bin = ensureVisionBinary(opts);
  const stdout = execFileSync(bin, ['--batch'], {
    input: JSON.stringify(jobs),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

const STAT_ROW_PATTERNS = [
  { key: 'weaponAttack', index: 0, re: /武器.*[攻政击]|[攻政]击[力为]|武器[攻政]/ },
  { key: 'attackSpeed', index: 1, re: /^攻\s*速$|攻速/ },
  { key: 'moveSpeed', index: 2, re: /^移\s*速$|移速/ },
  { key: 'critRate', index: 3, re: /[暴瀑豪景県]击率|击率/ },
  { key: 'critDamage', index: 4, re: /[暴瀑豪景県]击[伤害書善]|击[伤害書善]/ },
  { key: 'damageBonus', index: 5, re: /[伤份][害署書善]提升|提升/ },
];

const DAMAGE_LABEL_PATTERNS = {
  totalDamage: /[累紧]积造成[伤份][害書]值|造成[伤份][害書]值|[累紧]积造成/,
  gameSec: /^时\s*间$/,
  maxSingleHit: /单次最高[伤份][害書]|最高[伤份][害書]/,
  hitCount: /总[伤份][害書]次数|[伤份][害書]次数/,
};

function boxCenterY(box) {
  return box.y + box.h / 2;
}

function boxRight(box) {
  return box.x + box.w;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeCrop(key, x, y, w, h, extra = {}) {
  const cx = clamp(x, 0, 0.999);
  const cy = clamp(y, 0, 0.999);
  const cw = clamp(w, 0.002, 1 - cx);
  const ch = clamp(h, 0.002, 1 - cy);
  return { key, x: cx, y: cy, w: cw, h: ch, ...extra };
}

function looksNumeric(text) {
  return /\d/.test(text || '');
}

/**
 * Dynamically locates the training-room HUD panels from Pass-1 Vision observations.
 * Coordinates are expressed in normalized [0, 1] top-left space and scale with font height & aspect ratio.
 */
export function locateHudLayout(observations, width, height) {
  const ar = width && height ? width / height : 16 / 9;
  const obs = Array.isArray(observations) ? observations : [];

  // 1) Left stats panel ("· 当前属性")
  const leftCandidates = obs.filter(o => o.box.x < 0.55 && o.box.y > 0.12 && o.box.y < 0.85);
  const statAnchors = [];
  for (const row of STAT_ROW_PATTERNS) {
    const match = leftCandidates.find(o => {
      const t = o.text.replace(/\s+/g, '');
      if (row.key === 'attackSpeed' && /武器/.test(t)) return false;
      return row.re.test(t);
    });
    if (match) statAnchors.push({ ...row, obs: match, cy: boxCenterY(match.box) });
  }
  const statsHeader = obs.find(
    o => o.box.x < 0.50 && o.box.y > 0.10 && o.box.y < 0.45 && /当前属性|最大属性/.test(o.text)
  );

  let statsPanel = null;
  if (statAnchors.length >= 2) {
    const slopes = [];
    for (let i = 0; i < statAnchors.length; i++) {
      for (let j = i + 1; j < statAnchors.length; j++) {
        const di = statAnchors[j].index - statAnchors[i].index;
        if (di > 0) slopes.push((statAnchors[j].cy - statAnchors[i].cy) / di);
      }
    }
    const rowStep = median(slopes);
    const y0 = median(statAnchors.map(a => a.cy - a.index * rowStep));
    const labelX = median(statAnchors.map(a => a.obs.box.x));
    const labelH = median(statAnchors.map(a => a.obs.box.h));
    const labelMaxRight = Math.max(...statAnchors.map(a => boxRight(a.obs.box)));
    const unitX = rowStep / ar;

    // Locate observed value boxes on the 6 rows to tighten panel right boundary
    const rowValues = {};
    const rightEdges = [];
    const leftEdges = [];
    for (let i = 0; i < 6; i++) {
      const key = STAT_ROW_PATTERNS[i].key;
      const ry = y0 + i * rowStep;
      const matches = obs
        .filter(o => {
          const cy = boxCenterY(o.box);
          return (
            Math.abs(cy - ry) < rowStep * 0.44 &&
            o.box.x > labelMaxRight + unitX * 0.1 &&
            boxRight(o.box) < labelX + unitX * 9.2 &&
            looksNumeric(o.text)
          );
        })
        .sort((a, b) => a.box.x - b.box.x);
      if (matches.length) {
        rowValues[key] = matches[0];
        rightEdges.push(boxRight(matches[0].box));
        leftEdges.push(matches[0].box.x);
      }
    }

    const panelRightX = rightEdges.length
      ? Math.max(...rightEdges) + unitX * 0.22
      : labelX + unitX * 8.2;
    const valueLeftX = Math.max(
      labelMaxRight + unitX * 0.25,
      leftEdges.length ? Math.min(Math.min(...leftEdges) - unitX * 0.55, labelX + unitX * 3.2) : labelX + unitX * 3.0
    );

    const rows = {};
    for (let i = 0; i < 6; i++) {
      const key = STAT_ROW_PATTERNS[i].key;
      const ry = y0 + i * rowStep;
      rows[key] = {
        cy: ry,
        pass1: rowValues[key] || null,
        crop: makeCrop(
          key,
          valueLeftX,
          ry - rowStep * 0.45,
          Math.max(0.03, panelRightX - valueLeftX),
          rowStep * 0.90,
          { scale: 2.5, filter: 'none', languages: ['zh-Hans', 'en-US'] }
        ),
      };
    }

    statsPanel = {
      detected: true,
      anchorCount: statAnchors.length,
      headerText: statsHeader?.text || null,
      rowStep,
      labelH,
      box: {
        x: clamp(labelX - unitX * 0.4, 0, 1),
        y: clamp(y0 - rowStep * 1.3, 0, 1),
        w: clamp(panelRightX - (labelX - unitX * 0.4) + unitX * 0.2, 0, 1),
        h: clamp(rowStep * 7.0, 0, 1),
      },
      rows,
    };
  }

  // 2) Right damage panel ("累积造成伤害值", "时间", "单次最高伤害", "总伤害次数")
  const rightCandidates = obs.filter(o => o.box.x > 0.48 && o.box.y > 0.18 && o.box.y < 0.72);
  const dmgAnchors = {};
  for (const [key, re] of Object.entries(DAMAGE_LABEL_PATTERNS)) {
    const m = rightCandidates.find(o => re.test(o.text.replace(/\s+/g, '')));
    if (m) dmgAnchors[key] = m;
  }

  let damagePanel = null;
  const anchorList = Object.values(dmgAnchors);
  if (anchorList.length >= 2) {
    const labelH = median(anchorList.map(a => a.box.h));
    const unitX = labelH / ar;

    const topLabelY = median(
      [dmgAnchors.totalDamage, dmgAnchors.gameSec].filter(Boolean).map(a => a.box.y)
    );
    const botLabelY = median(
      [dmgAnchors.maxSingleHit, dmgAnchors.hitCount].filter(Boolean).map(a => a.box.y)
    );
    const pairGap =
      topLabelY != null && botLabelY != null && botLabelY > topLabelY
        ? botLabelY - topLabelY
        : labelH * 2.18;
    const row1LabelY = topLabelY ?? botLabelY - pairGap;
    const row2LabelY = botLabelY ?? topLabelY + pairGap;

    const col1Right = dmgAnchors.totalDamage
      ? boxRight(dmgAnchors.totalDamage.box)
      : dmgAnchors.maxSingleHit
        ? boxRight(dmgAnchors.maxSingleHit.box) + unitX * 1.25
        : dmgAnchors.hitCount
          ? dmgAnchors.hitCount.box.x + unitX * 0.4
          : 0.882;
    const col2Right = Math.max(
      dmgAnchors.gameSec ? boxRight(dmgAnchors.gameSec.box) : 0,
      dmgAnchors.hitCount ? boxRight(dmgAnchors.hitCount.box) : 0
    ) || col1Right + unitX * 3.6;
    const col2Left = col1Right + unitX * 0.25;
    const col1Left = Math.max(0.45, col1Right - unitX * 16.0);

    const row1ValY = row1LabelY + pairGap * 0.50;
    const row1ValH = pairGap * 0.56;
    const row2ValY = row2LabelY + pairGap * 0.48;
    const row2ValH = pairGap * 0.62;

    const findInRect = (rx, ry, rw, rh) => {
      const hits = obs
        .filter(o => {
          const cx = o.box.x + o.box.w / 2;
          const cy = boxCenterY(o.box);
          return (
            cx >= rx - unitX * 0.4 &&
            cx <= rx + rw + unitX * 0.4 &&
            cy >= ry - labelH * 0.2 &&
            cy <= ry + rh + labelH * 0.2 &&
            looksNumeric(o.text)
          );
        })
        .sort((a, b) => b.box.w - a.box.w);
      return hits[0] || null;
    };

    const fields = {
      totalDamage: {
        pass1: findInRect(col1Left, row1ValY, col1Right - col1Left, row1ValH),
        crop: makeCrop(
          'totalDamage',
          col1Left,
          row1ValY - labelH * 0.15,
          col1Right - col1Left + unitX * 0.35,
          row1ValH + labelH * 0.25,
          { scale: 2.5, filter: 'none', languages: ['zh-Hans', 'en-US'] }
        ),
      },
      gameSec: {
        pass1: findInRect(col2Left, row1ValY, col2Right - col2Left, row1ValH),
        crop: makeCrop(
          'gameSec',
          col2Left,
          row1ValY - labelH * 0.15,
          col2Right - col2Left + unitX * 0.55,
          row1ValH + labelH * 0.25,
          { scale: 2.5, filter: 'none', languages: ['zh-Hans', 'en-US'] }
        ),
      },
      maxSingleHit: {
        pass1: findInRect(col1Left, row2ValY, col1Right - col1Left, row2ValH),
        crop: makeCrop(
          'maxSingleHit',
          col1Left,
          row2ValY - labelH * 0.15,
          col1Right - col1Left + unitX * 0.35,
          row2ValH + labelH * 0.25,
          { scale: 2.5, filter: 'none', languages: ['zh-Hans', 'en-US'] }
        ),
      },
      hitCount: {
        pass1: findInRect(col2Left, row2ValY, col2Right - col2Left, row2ValH),
        crop: makeCrop(
          'hitCount',
          col2Left,
          row2ValY - labelH * 0.15,
          col2Right - col2Left + unitX * 0.55,
          row2ValH + labelH * 0.25,
          { scale: 2.5, filter: 'none', languages: ['zh-Hans', 'en-US'] }
        ),
      },
    };

    damagePanel = {
      detected: true,
      anchorCount: anchorList.length,
      box: {
        x: col1Left,
        y: row1LabelY,
        w: col2Right - col1Left,
        h: row2ValY + row2ValH - row1LabelY,
      },
      fields,
    };
  }

  // 3) Top-left HUD bar (HP & Ammo)
  const topObs = obs.filter(o => o.box.y < 0.12 && o.box.x < 0.65);
  const hpLabel = topObs.find(o => /^HP$/i.test(o.text.trim()) && o.box.x < 0.20);
  const ammoPass1 = topObs.find(o => {
    if (hpLabel && o.box.x < hpLabel.box.x + hpLabel.box.w * 2) return false;
    const t = o.text.replace(/\s+/g, '');
    return o.box.x > 0.20 && (/\d+\/\d+/.test(t) || /^[=≡\-~]?\d{4,6}$/.test(t));
  });
  const hpValuePass1 = hpLabel
    ? topObs.find(o => {
        if (o === hpLabel || o === ammoPass1) return false;
        return o.box.x > hpLabel.box.x && o.box.x < (ammoPass1 ? ammoPass1.box.x : 0.36) && /\d/.test(o.text);
      })
    : null;

  let hudTop = null;
  if (hpLabel || ammoPass1) {
    const refH = hpLabel?.box.h || ammoPass1?.box.h || 0.042;
    const unitX = refH / ar;
    // Prefer statsPanel.rowStep for horizontal HUD scaling because it is fitted across 6 rows with <0.2% jitter.
    const stableUnitX = statsPanel ? statsPanel.rowStep / ar : null;
    let ammoCrop = null;
    let ammoTrimCrop = null;
    if (hpLabel && stableUnitX) {
      // Relative to HP label, the bullet icon ends at ~11.12 * stableUnitX and ammo digits span [11.12, 14.0] * stableUnitX.
      const estLeft = hpLabel.box.x + stableUnitX * 11.12;
      const estRight = Math.max(
        ammoPass1 ? boxRight(ammoPass1.box) + stableUnitX * 0.2 : 0,
        hpLabel.box.x + stableUnitX * 14.05
      );
      const topY = Math.min(hpLabel.box.y, ammoPass1?.box.y ?? hpLabel.box.y) - refH * 0.2;
      ammoCrop = makeCrop('ammo', estLeft, topY, Math.max(stableUnitX * 2.7, estRight - estLeft), refH * 1.45, {
        scale: 2.0,
        filter: 'none',
        languages: ['en-US'],
      });
    } else if (hpLabel) {
      const estLeft = hpLabel.box.x + unitX * 15.6;
      const estRight = ammoPass1
        ? Math.max(boxRight(ammoPass1.box) + unitX * 0.35, hpLabel.box.x + unitX * 20.6)
        : hpLabel.box.x + unitX * 20.6;
      const topY = Math.min(hpLabel.box.y, ammoPass1?.box.y ?? hpLabel.box.y) - refH * 0.18;
      ammoCrop = makeCrop('ammo', estLeft, topY, Math.max(unitX * 3.6, estRight - estLeft), refH * 1.4, {
        scale: 2.0,
        filter: 'none',
        languages: ['en-US'],
      });
    } else if (ammoPass1) {
      const b = ammoPass1.box;
      const iconW = stableUnitX ? stableUnitX * 0.72 : unitX * 1.05;
      ammoCrop = makeCrop('ammo', b.x - unitX * 0.1, b.y - b.h * 0.18, b.w + unitX * 0.35, b.h * 1.4, {
        scale: 2.0,
        filter: 'none',
        languages: ['en-US'],
      });
      ammoTrimCrop = makeCrop(
        'ammo_trim',
        b.x + iconW,
        b.y - b.h * 0.18,
        Math.max(unitX * 2.6, b.w - iconW + unitX * 0.25),
        b.h * 1.4,
        { scale: 2.0, filter: 'none', languages: ['en-US'] }
      );
    }

    const hpCrop = hpLabel
      ? makeCrop(
          'hp',
          boxRight(hpLabel.box) + unitX * 0.4,
          hpLabel.box.y - refH * 0.15,
          stableUnitX ? stableUnitX * 8.4 : unitX * 12.2,
          refH * 1.35,
          { scale: 2.0, filter: 'none', languages: ['en-US'] }
        )
      : null;

    hudTop = {
      detected: true,
      hpLabel: hpLabel || null,
      hpValuePass1: hpValuePass1 || null,
      ammoPass1: ammoPass1 || null,
      hpCrop,
      ammoCrop,
      ammoTrimCrop,
    };
  }

  return { statsPanel, damagePanel, hudTop };
}

// --- Field Parsers ---

function cleanNumericText(raw) {
  return String(raw || '')
    .trim()
    .replace(/[，、]/g, ',')
    .replace(/[。]/g, '.')
    .replace(/\s+/g, '');
}

/**
 * Parses a grouped integer string (e.g. "473,503,808", "109,554,272%", "5,805,502,000,000,000,000,000").
 * Tolerates occasional comma-as-dot OCR slips when strictly 3-digit grouped (e.g. "473,503.808").
 */
export function parseGroupedInteger(raw, opts = {}) {
  const { stripPercent = false, keepString = false } = opts;
  const cleaned = cleanNumericText(raw);
  if (!cleaned) return null;
  let body = cleaned;
  let unit = '';
  if (stripPercent && body.endsWith('%')) {
    unit = '%';
    body = body.slice(0, -1);
  }
  // Remove leading OCR artifact punctuation (e.g. "-1240..." or "•")
  body = body.replace(/^[^0-9]+/, '').replace(/[^0-9,.]+$/, '');
  if (!body || !/\d/.test(body)) return null;

  // Accept plain digits or 3-digit grouped numbers (allowing "." as accidental comma)
  let digits = null;
  if (/^\d+$/.test(body)) {
    digits = body;
  } else if (/^\d{1,3}(?:[,.]\d{3})+$/.test(body)) {
    digits = body.replace(/[,.]/g, '');
  } else {
    // Fallback: if comma-separated chunks exist with minor spacing/noise, strip separators if mostly digits
    const candidate = body.replace(/[,.]/g, '');
    if (/^\d+$/.test(candidate)) digits = candidate;
  }
  if (!digits) return null;
  const normalized = digits.replace(/^0+(?=\d)/, '');
  if (keepString) {
    return { value: normalized, unit };
  }
  const num = Number(normalized);
  if (!Number.isSafeInteger(num)) {
    return { value: normalized, unit };
  }
  return { value: num, unit };
}

export function parseDecimalWithUnit(raw, expectedUnit = '') {
  const cleaned = cleanNumericText(raw);
  if (!cleaned) return null;
  const m = cleaned.match(/(\d+(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  let unit = m[2] || expectedUnit;
  if (/^\/?秒$/.test(unit)) unit = '/秒';
  return { value: num, unit };
}

export function parseRatioPair(raw, opts = {}) {
  const { maxDigits = 6 } = opts;
  const cleaned = cleanNumericText(raw).replace(/[|｜\\]/g, '/');
  if (!cleaned) return null;
  const m = cleaned.match(/(\d{1,6})\/(\d{1,6})/);
  if (!m) return null;
  const current = Number(m[1]);
  const max = Number(m[2]);
  if (!Number.isFinite(current) || !Number.isFinite(max) || max <= 0) return null;
  if (String(current).length > maxDigits || String(max).length > maxDigits) return null;
  return { current, max };
}

function combineCropObservations(observations) {
  if (!Array.isArray(observations) || observations.length === 0) return null;
  const sorted = [...observations].sort((a, b) => a.box.x - b.box.x);
  const text = sorted.map(o => o.text).join('').trim();
  const confidence = Math.min(...sorted.map(o => o.confidence));
  return { text, confidence, parts: sorted };
}

function scoreParsedField(fieldKey, candidate) {
  if (!candidate || !candidate.text) return -1;
  const conf = candidate.confidence || 0;
  let score = conf;
  const raw = candidate.text.trim();
  const stripped = raw.replace(/\s+/g, '');
  const isPass1 = candidate.source === 'pass1';

  if (fieldKey === 'ammo') {
    const pair = parseRatioPair(raw);
    if (!pair) return -1;
    score += 1.0;
    // Prefer clean curr <= max (catches bullet icon turning "81/129" into "281/129")
    if (pair.current <= pair.max) score += 0.8;
    // Penalize leading junk before digits
    if (/^\d+\/\d+$/.test(stripped)) score += 0.4;
    if (isPass1 && /^\d+\/\d+$/.test(stripped) && pair.current <= pair.max && conf >= 0.5) score += 0.2;
    return score;
  }
  if (fieldKey === 'hp') {
    const pair = parseRatioPair(raw);
    if (!pair) return -1;
    score += 1.0;
    if (pair.current <= pair.max) score += 0.6;
    return score;
  }
  if (fieldKey === 'attackSpeed') {
    const parsed = parseDecimalWithUnit(raw, '/秒');
    if (!parsed) return -1;
    score += 1.0;
    if (parsed.unit === '/秒') score += 0.4;
    if (isPass1 && /^\d+(?:\.\d+)?\/秒$/.test(stripped) && conf >= 0.5) score += 0.35;
    return score;
  }
  if (fieldKey === 'critRate' || fieldKey === 'critDamage' || fieldKey === 'damageBonus') {
    const parsed = parseGroupedInteger(raw, { stripPercent: true });
    if (!parsed) return -1;
    score += 1.0;
    if (parsed.unit === '%') score += 0.35;
    const strictGrouped = /^\d{1,3}(?:,\d{3})*%$/.test(stripped);
    if (strictGrouped) score += 0.35;
    if (isPass1 && strictGrouped && conf >= 0.5) score += 0.6;
    return score;
  }
  if (fieldKey === 'totalDamage' || fieldKey === 'maxSingleHit') {
    const parsed = parseGroupedInteger(raw, { keepString: true });
    if (!parsed) return -1;
    score += 1.0;
    const strictGrouped = /^\d{1,3}(?:,\d{3})*$/.test(stripped) || /^\d+$/.test(stripped);
    if (strictGrouped) score += 0.6;
    if (isPass1 && strictGrouped && conf >= 0.5) score += 0.55;
    if (/[A-Za-z]/.test(stripped)) score -= 0.7;
    return score;
  }
  // weaponAttack, moveSpeed, gameSec, hitCount
  const parsed = parseGroupedInteger(raw);
  if (!parsed) return -1;
  score += 1.0;
  const strictGrouped = /^\d{1,3}(?:,\d{3})*$/.test(stripped) || /^\d+$/.test(stripped);
  if (strictGrouped) score += 0.4;
  if (isPass1 && strictGrouped && conf >= 0.5) {
    score += fieldKey === 'gameSec' ? 0.9 : 0.55;
  }
  return score;
}

function buildFieldObject(fieldKey, chosen, fallbackSource = null) {
  if (!chosen) return null;
  const raw = chosen.text.trim();
  const confidence = Number((chosen.confidence ?? 0).toFixed(4));
  const source = chosen.source || fallbackSource || 'pass1';

  if (fieldKey === 'ammo' || fieldKey === 'hp') {
    const pair = parseRatioPair(raw);
    if (!pair) return null;
    return {
      current: pair.current,
      max: pair.max,
      raw,
      unit: '',
      confidence,
      source,
    };
  }
  if (fieldKey === 'attackSpeed') {
    const parsed = parseDecimalWithUnit(raw, '/秒');
    if (!parsed) return null;
    return {
      value: parsed.value,
      raw,
      unit: parsed.unit || '/秒',
      confidence,
      source,
    };
  }
  if (fieldKey === 'critRate' || fieldKey === 'critDamage' || fieldKey === 'damageBonus') {
    const parsed = parseGroupedInteger(raw, { stripPercent: true });
    if (!parsed) return null;
    return {
      value: parsed.value,
      raw,
      unit: parsed.unit || '%',
      confidence,
      source,
    };
  }
  if (fieldKey === 'totalDamage' || fieldKey === 'maxSingleHit') {
    const parsed = parseGroupedInteger(raw, { keepString: true });
    if (!parsed) return null;
    return {
      value: parsed.value,
      raw,
      unit: '',
      confidence,
      source,
    };
  }
  if (fieldKey === 'gameSec') {
    const parsed = parseGroupedInteger(raw);
    if (!parsed) return null;
    return {
      value: parsed.value,
      raw,
      unit: '秒',
      confidence,
      source,
    };
  }
  const parsed = parseGroupedInteger(raw);
  if (!parsed) return null;
  return {
    value: parsed.value,
    raw,
    unit: '',
    confidence,
    source,
  };
}

function pickBestCandidate(fieldKey, candidates) {
  let best = null;
  let bestScore = -1;
  for (const cand of candidates) {
    if (!cand) continue;
    const score = scoreParsedField(fieldKey, cand);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * Combines Pass 1 (full-frame) and Pass 2 (upscaled ROI crops) into a structured HUD reading.
 */
export function extractHudReading(pass1Result, pass2Result = null) {
  const width = pass1Result.width || 0;
  const height = pass1Result.height || 0;
  const layout = locateHudLayout(pass1Result.observations || [], width, height);

  const cropMap = new Map();
  if (pass2Result?.crops) {
    for (const c of pass2Result.crops) {
      cropMap.set(c.key, combineCropObservations(c.observations));
    }
  }

  const fields = {
    gameSec: null,
    weaponAttack: null,
    attackSpeed: null,
    moveSpeed: null,
    critRate: null,
    critDamage: null,
    damageBonus: null,
    ammo: null,
    hp: null,
    totalDamage: null,
    maxSingleHit: null,
    hitCount: null,
  };

  if (layout.statsPanel) {
    for (const [key, row] of Object.entries(layout.statsPanel.rows)) {
      const p2 = cropMap.get(key);
      const p1 = row.pass1 ? { text: row.pass1.text, confidence: row.pass1.confidence, source: 'pass1' } : null;
      const p2Cand = p2 ? { text: p2.text, confidence: p2.confidence, source: 'pass2' } : null;
      // Prefer Pass 2 when tied because 3x upscaling resolves comma vs period clearly
      const best = pickBestCandidate(key, [p2Cand, p1]);
      fields[key] = buildFieldObject(key, best);
    }
  }

  if (layout.damagePanel) {
    for (const [key, item] of Object.entries(layout.damagePanel.fields)) {
      const p2 = cropMap.get(key);
      const p1 = item.pass1 ? { text: item.pass1.text, confidence: item.pass1.confidence, source: 'pass1' } : null;
      const p2Cand = p2 ? { text: p2.text, confidence: p2.confidence, source: 'pass2' } : null;
      // For short single/double-digit gameSec, full-context Pass 1 is more reliable than an isolated 1-char crop.
      const order = key === 'gameSec' ? [p1, p2Cand] : [p2Cand, p1];
      const best = pickBestCandidate(key, order);
      fields[key] = buildFieldObject(key, best);
    }
  }

  if (layout.hudTop) {
    const ammoP2 = cropMap.get('ammo');
    const ammoTrimP2 = cropMap.get('ammo_trim');
    const ammoP1 = layout.hudTop.ammoPass1
      ? { text: layout.hudTop.ammoPass1.text, confidence: layout.hudTop.ammoPass1.confidence, source: 'pass1' }
      : null;
    const bestAmmo = pickBestCandidate('ammo', [
      ammoP2 ? { ...ammoP2, source: 'pass2' } : null,
      ammoTrimP2 ? { ...ammoTrimP2, source: 'pass2_trim' } : null,
      ammoP1,
    ]);
    fields.ammo = buildFieldObject('ammo', bestAmmo);

    const hpP2 = cropMap.get('hp');
    const hpP1 = layout.hudTop.hpValuePass1
      ? { text: layout.hudTop.hpValuePass1.text, confidence: layout.hudTop.hpValuePass1.confidence, source: 'pass1' }
      : null;
    const bestHp = pickBestCandidate('hp', [
      hpP2 ? { ...hpP2, source: 'pass2' } : null,
      hpP1,
    ]);
    fields.hp = buildFieldObject('hp', bestHp);
  }

  const warnings = [];
  if (!layout.statsPanel) warnings.push('未检测到左侧「当前属性」面板，请在训练室展开当前属性后再采集');
  if (!layout.damagePanel) warnings.push('未检测到右侧训练室伤害统计面板');
  if (fields.ammo && fields.ammo.current > fields.ammo.max) {
    warnings.push(`弹药读数异常（${fields.ammo.raw}），可能包含左侧图标干扰`);
  }

  return {
    path: pass1Result.path,
    resolution: { width, height },
    panels: {
      stats: layout.statsPanel ? { detected: true, anchorCount: layout.statsPanel.anchorCount, box: layout.statsPanel.box } : { detected: false },
      damage: layout.damagePanel ? { detected: true, anchorCount: layout.damagePanel.anchorCount, box: layout.damagePanel.box } : { detected: false },
      hudTop: layout.hudTop ? { detected: true } : { detected: false },
    },
    fields,
    warnings,
  };
}

/**
 * Builds Pass-2 crop specifications from a Pass-1 result.
 */
export function buildPass2Crops(pass1Result) {
  const layout = locateHudLayout(pass1Result.observations || [], pass1Result.width, pass1Result.height);
  const crops = [];
  if (layout.statsPanel) {
    for (const row of Object.values(layout.statsPanel.rows)) crops.push(row.crop);
  }
  if (layout.damagePanel) {
    for (const item of Object.values(layout.damagePanel.fields)) crops.push(item.crop);
  }
  if (layout.hudTop) {
    if (layout.hudTop.ammoCrop) crops.push(layout.hudTop.ammoCrop);
    if (layout.hudTop.ammoTrimCrop) crops.push(layout.hudTop.ammoTrimCrop);
    if (layout.hudTop.hpCrop) crops.push(layout.hudTop.hpCrop);
  }
  return crops;
}

/**
 * High-level API: recognizes training-room HUD fields from one or more image files using two-pass Vision OCR.
 */
export function recognizeTrainingFrames(imagePaths, opts = {}) {
  const runner = opts.ocrRunner || runVisionBatch;
  const twoPass = opts.twoPass !== false;
  if (!imagePaths.length) return [];

  const pass1Jobs = imagePaths.map((p, idx) => ({
    id: String(idx),
    path: path.resolve(p),
    languages: ['zh-Hans', 'en-US'],
  }));
  const pass1Results = runner(pass1Jobs, opts);

  let pass2ById = new Map();
  if (twoPass) {
    const pass2Jobs = [];
    for (const r of pass1Results) {
      if (r.error) continue;
      const crops = buildPass2Crops(r);
      if (crops.length) {
        pass2Jobs.push({ id: r.id, path: r.path, crops });
      }
    }
    if (pass2Jobs.length) {
      const pass2Results = runner(pass2Jobs, opts);
      pass2ById = new Map(pass2Results.map(r => [r.id, r]));
    }
  }

  return pass1Results.map(r => {
    if (r.error) {
      return {
        path: r.path,
        error: r.error,
        resolution: { width: 0, height: 0 },
        panels: { stats: { detected: false }, damage: { detected: false }, hudTop: { detected: false } },
        fields: {},
        warnings: [r.error],
      };
    }
    return extractHudReading(r, pass2ById.get(r.id) || null);
  });
}
