/*
 * decor-components.js — 装饰素材的可复用图层组件。
 *
 * 只生成普通 document layer（image / text），不直接画到画布。
 * 长缎带用 左端帽 + 可变中段 + 右端帽 三段拼，避免直接拉伸端头金边/星饰。
 */

const FONT = '"ZCOOL KuaiLe","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
const uid = () => crypto.randomUUID();

function image(asset, { x, y, w, h, opacity = 1, rotation = 0, flipX = false, flipY = false, name = '装饰' }) {
  return {
    id: uid(), type: 'image', name, x, y, w, h, rotation,
    flipX, flipY, opacity, visible: true, locked: false,
    assetId: asset.assetId, fit: 'fill',
  };
}

function label(text, { x, y, w, h, size, color, align = 'center' }) {
  return {
    id: uid(), type: 'text', name: '缎带文字', x, y, w, h, rotation: 0,
    opacity: 1, visible: true, locked: false, text: String(text),
    fontSize: size, color, fontWeight: 900, textAlign: align,
    lineHeight: 1, fontFamily: FONT, valign: 'middle',
  };
}

export function sectionTitle({
  assets, x, y, w, h, text,
  fontSize = 28, textColor = '#ffffff', align = 'center',
  opacity = 1, rotation = 0, flipX = false, flipY = false, textOffsetY = 0, textOffsetX = 0,
}) {
  const left = assets.left;
  const cap = Math.min(left.width * (h / left.height), w * 0.3);
  const midWidth = Math.max(1, w - cap * 2);
  const bandTop = Number.isFinite(left.bandTop) ? left.bandTop : 0;
  const bandHeight = Number.isFinite(left.bandHeight) ? left.bandHeight : 1;
  return [
    image(left, { x, y, w: cap, h, opacity, rotation, flipX, flipY, name: '缎带左端' }),
    image(assets.mid, { x: x + cap, y, w: midWidth, h, opacity, rotation, flipX, flipY, name: '缎带中段' }),
    image(assets.right, { x: x + w - cap, y, w: cap, h, opacity, rotation, flipX, flipY, name: '缎带右端' }),
    label(text, {
      x: x + cap + 4 + textOffsetX, y: y + bandTop * h + textOffsetY,
      w: Math.max(20, midWidth - 8), h: Math.max(1, bandHeight * h),
      size: fontSize, color: textColor, align,
    }),
  ];
}

export function decorativeDivider({ asset, x, y, w, h, opacity = 1, rotation = 0, flipX = false, flipY = false }) {
  return [image(asset, { x, y, w, h, opacity, rotation, flipX, flipY, name: '分隔线' })];
}

export function cornerFrame({ asset, x, y, w, h, opacity = 1, rotation = 0, flipX = false, flipY = false }) {
  return [image(asset, { x, y, w, h, opacity, rotation, flipX, flipY, name: '角花' })];
}

export function decorativeBullet({ asset, x, y, size = 13, opacity = 1, rotation = 0, flipX = false, flipY = false }) {
  return [image(asset, { x, y, w: size, h: size, opacity, rotation, flipX, flipY, name: '项目符号' })];
}
