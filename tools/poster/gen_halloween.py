"""垃圾屋推荐兑换表 · 万圣节版（全新设计，不使用原模板素材）
三档上下排列的横条，常规每行 5 件，含牵引组时可排 6 件。
运行: /usr/local/bin/python3 gen_halloween.py                     -> 基础版 V.13.5
      MIAO=orange|purple /usr/local/bin/python3 gen_halloween.py -> 妙音天女两版 V.13.6
"""
import os, math, json, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
_A = '/System/Library/AssetsV2/com_apple_MobileAsset_Font8'
F_HAIBAO = (os.path.expanduser('~/Library/Fonts/24ea1fc9af3989cb49d73a1239fb8509.ttf'), 0)   # 华康海报体W12
F_WAWA = (f'{_A}/37618f984b05fb22375ca0987912653aba363389.asset/AssetData/WawaSC-Regular.otf', 0)  # 娃娃体
F_YUAN = (f'{_A}/4a418d1fa4860652a3241e8ee457806c8557fc64.asset/AssetData/Yuanti.ttc', 2)      # 圆体-简 粗
F_EN = ('/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf', 0)

CHRISTMAS_LAYER = '--christmas-layer' in sys.argv
# 万圣节沿用旧名单及其两份候选稿，当前圣诞版的分档和版本号由配置指定。
MIAO = '' if CHRISTMAS_LAYER else os.environ.get('MIAO', '')
OUT_DIR = os.path.expanduser(os.environ.get('POSTER_OUT_DIR', os.path.join(ROOT, 'cache', 'posters')))
OUT = {
    '': os.path.join(OUT_DIR, '垃圾屋推荐兑换表-万圣节.png'),
    'orange': os.path.join(OUT_DIR, '垃圾屋推荐兑换表-万圣节-妙音天女在橙色.png'),
    'purple': os.path.join(OUT_DIR, '垃圾屋推荐兑换表-万圣节-妙音天女在紫色.png'),
}[MIAO]

config = 'exchange.json' if CHRISTMAS_LAYER else 'exchange-v13.5.json'
with open(os.path.join(HERE, config), encoding='utf-8') as f:
    data = json.load(f)
VERSION = data['version'] if CHRISTMAS_LAYER else ('V.13.6' if MIAO else 'V.13.5')
TITLE, INTRO, SIGN = data['title'], data['intro'], list(data['sign'])
if os.environ.get('POSTER_AUTHOR') and len(SIGN) >= 2:
    SIGN[1] = os.environ['POSTER_AUTHOR']
TIERS = data['tiers']
PALETTES = [
    dict(main=(242, 133, 46), dark=(190, 88, 18), top=(255, 245, 234), bot=(255, 226, 196)),
    dict(main=(150, 102, 214), dark=(100, 60, 166), top=(248, 242, 255), bot=(230, 216, 251)),
    dict(main=(80, 172, 104), dark=(40, 120, 64), top=(242, 252, 240), bot=(216, 241, 212)),
]
for tier, palette in zip(TIERS, PALETTES, strict=True):
    tier.update(palette)
if MIAO == 'orange': TIERS[0]['items'].append(('妙音天女', 4236))
if MIAO == 'purple': TIERS[1]['items'].append(('妙音天女', 4236))

INK = (62, 44, 82)
W = 1600
BX0, BX1 = 70, W - 70                 # band horizontal extent
PER_ROW = 5
ROW_WIDTH = BX1 - BX0 - 80
ICON, PLATE_W, PLATE_H = 130, 184, 42
CARD_H = ICON + PLATE_H - 8
PITCH = 228
BAND_PAD_T, BAND_PAD_B = 86, 40
BAND_GAP = 66
HEAD_Y0, HEAD_Y1 = 40, 300

def font(spec, s): return ImageFont.truetype(spec[0], s, index=spec[1])

# ---------- layout planning ----------
def plan(t):
    """Return list of rows; each row is a list of ('item', name, id) or ('group', title, items)."""
    items = list(t['items']); rows = []
    while items:
        rows.append([('item', name, iid) for name, iid in items[:PER_ROW]]); items = items[PER_ROW:]
    if t.get('group'):
        gt, gi = t['group']
        if rows and len(rows[-1]) + len(gi) <= PER_ROW + 1:
            rows[-1].append(('group', gt, gi))
        else:
            rows.append([('group', gt, gi)])
    return rows

def slots_of(cell): return len(cell[2]) if cell[0] == 'group' else 1

PLANS = [plan(t) for t in TIERS]
def band_h(rows): return BAND_PAD_T + (len(rows) - 1) * PITCH + CARD_H + BAND_PAD_B
y = HEAD_Y1 + 70
BAND_Y = []
for rows in PLANS:
    BAND_Y.append(y); y += band_h(rows) + BAND_GAP
FOOT_Y = y - BAND_GAP + 30
H = FOOT_Y + 74

# ---------- helpers ----------
def rmask(w, h, r, ss=3):
    m = Image.new('L', (int(w) * ss, int(h) * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, int(w) * ss - 1, int(h) * ss - 1], radius=r * ss, fill=255)
    return m.resize((int(w), int(h)), Image.LANCZOS)

def vgrad(w, h, a, b):
    g = Image.new('RGB', (1, h))
    for yy in range(h):
        k = yy / max(1, h - 1)
        g.putpixel((0, yy), tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3)))
    return g.resize((w, h))

def hgrad(w, h, stops):
    g = Image.new('RGB', (w, 1))
    for x in range(w):
        k = x / max(1, w - 1) * (len(stops) - 1)
        i = min(int(k), len(stops) - 2); f = k - i
        g.putpixel((x, 0), tuple(int(stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f) for c in range(3)))
    return g.resize((w, h))

def shadow(img, box, r, off=(0, 8), blur=14, color=(70, 40, 90, 60)):
    x0, y0, x1, y1 = [int(v) for v in box]
    pad = blur * 3
    sh = Image.new('RGBA', (x1 - x0 + 2 * pad, y1 - y0 + 2 * pad), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([pad, pad, pad + x1 - x0, pad + y1 - y0], radius=r, fill=color)
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    img.alpha_composite(sh, (x0 - pad + off[0], y0 - pad + off[1]))

def text_w(f, s):
    b = f.getbbox(s); return b[2] - b[0]

def gradient_text(img, xy, s, f, stops, inner=INK, inner_w=5, outer_w=11):
    d = ImageDraw.Draw(img)
    d.text(xy, s, font=f, fill=(255, 255, 255), stroke_width=outer_w, stroke_fill=(255, 255, 255), anchor='mm')
    d.text(xy, s, font=f, fill=inner, stroke_width=inner_w, stroke_fill=inner, anchor='mm')
    m = Image.new('L', img.size, 0)
    ImageDraw.Draw(m).text(xy, s, font=f, fill=255, anchor='mm')
    bb = m.getbbox()
    g = hgrad(bb[2] - bb[0], bb[3] - bb[1], stops).convert('RGBA')
    img.paste(g, bb[:2], m.crop(bb))

def pumpkin(d, cx, cy, s, face=True):
    o, od = (247, 140, 52), (196, 92, 20)
    for dx, w in ((-0.55, 0.62), (0.55, 0.62), (-0.25, 0.6), (0.25, 0.6), (0, 0.58)):
        d.ellipse([cx + dx * s - w * s, cy - 0.78 * s, cx + dx * s + w * s, cy + 0.78 * s], fill=o, outline=od, width=max(2, int(s * 0.07)))
    d.rounded_rectangle([cx - 0.1 * s, cy - 1.05 * s, cx + 0.12 * s, cy - 0.68 * s], radius=int(s * 0.06), fill=(92, 140, 60))
    d.ellipse([cx + 0.08 * s, cy - 1.08 * s, cx + 0.5 * s, cy - 0.86 * s], fill=(110, 170, 70))
    if face:
        d.polygon([(cx - 0.45 * s, cy - 0.05 * s), (cx - 0.15 * s, cy - 0.05 * s), (cx - 0.3 * s, cy - 0.33 * s)], fill=INK)
        d.polygon([(cx + 0.15 * s, cy - 0.05 * s), (cx + 0.45 * s, cy - 0.05 * s), (cx + 0.3 * s, cy - 0.33 * s)], fill=INK)
        d.chord([cx - 0.45 * s, cy - 0.05 * s, cx + 0.45 * s, cy + 0.45 * s], 0, 180, fill=INK)

def bat(d, cx, cy, s, col=(78, 56, 104)):
    # body
    d.ellipse([cx - 0.16 * s, cy - 0.22 * s, cx + 0.16 * s, cy + 0.26 * s], fill=col)
    d.polygon([(cx - 0.13 * s, cy - 0.14 * s), (cx - 0.16 * s, cy - 0.36 * s), (cx - 0.03 * s, cy - 0.2 * s)], fill=col)
    d.polygon([(cx + 0.13 * s, cy - 0.14 * s), (cx + 0.16 * s, cy - 0.36 * s), (cx + 0.03 * s, cy - 0.2 * s)], fill=col)
    for sg in (-1, 1):   # wings with scalloped lower edge
        pts = [(cx + sg * 0.12 * s, cy - 0.12 * s), (cx + sg * 0.5 * s, cy - 0.42 * s), (cx + sg * 1.0 * s, cy - 0.3 * s),
               (cx + sg * 0.82 * s, cy + 0.05 * s), (cx + sg * 0.66 * s, cy - 0.02 * s), (cx + sg * 0.52 * s, cy + 0.14 * s),
               (cx + sg * 0.36 * s, cy + 0.04 * s), (cx + sg * 0.14 * s, cy + 0.14 * s)]
        d.polygon(pts, fill=col)

def star(d, cx, cy, r, col, inner=0.45):
    d.polygon([(cx + (r if i % 2 == 0 else r * inner) * math.cos(-math.pi / 2 + i * math.pi / 5),
                cy + (r if i % 2 == 0 else r * inner) * math.sin(-math.pi / 2 + i * math.pi / 5)) for i in range(10)], fill=col)

def fit(spec, s, maxw, size):
    while size > 12:
        f = font(spec, size)
        if text_w(f, s) <= maxw: return f
        size -= 1
    return font(spec, 12)

# ---------- background ----------
if CHRISTMAS_LAYER:
    img = Image.new('RGBA', (W, H))
else:
    bg = Image.open(os.path.join(HERE, 'halloween_bg.jpg')).convert('RGB')
    sc = max(W / bg.width, H / bg.height)
    bg = bg.resize((math.ceil(bg.width * sc), math.ceil(bg.height * sc)), Image.LANCZOS)
    bg = bg.crop(((bg.width - W) // 2, (bg.height - H) // 2, (bg.width - W) // 2 + W, (bg.height - H) // 2 + H))
    img = bg.convert('RGBA')

# ---------- header ----------
hx0, hx1 = 150, W - 150
shadow(img, (hx0, HEAD_Y0, hx1, HEAD_Y1), 48)
ring = hgrad(hx1 - hx0, HEAD_Y1 - HEAD_Y0, [(247, 140, 52), (160, 110, 220), (90, 182, 114)]).convert('RGBA')
img.paste(ring, (hx0, HEAD_Y0), rmask(hx1 - hx0, HEAD_Y1 - HEAD_Y0, 48))
inner = Image.new('RGBA', (hx1 - hx0 - 14, HEAD_Y1 - HEAD_Y0 - 14), (255, 252, 246, 255))
img.paste(inner, (hx0 + 7, HEAD_Y0 + 7), rmask(inner.width, inner.height, 42))
d = ImageDraw.Draw(img)
d.rounded_rectangle([hx0 + 16, HEAD_Y0 + 16, hx1 - 16, HEAD_Y1 - 16], radius=34, outline=(238, 226, 246), width=2)

ft = font(F_HAIBAO, 104)
tw = text_w(ft, TITLE)
tcx, tcy = W / 2 - 52, HEAD_Y0 + 112
gradient_text(img, (tcx, tcy), TITLE, ft, [(255, 146, 54), (236, 100, 124), (146, 94, 222)])
d = ImageDraw.Draw(img)
fv = font(F_EN, 30); vw = text_w(fv, VERSION)
vx0 = tcx + tw / 2 + 30; vy0 = tcy - 24
d.rounded_rectangle([vx0, vy0, vx0 + vw + 36, vy0 + 48], radius=24, fill=(170, 228, 88), outline=INK, width=3)
d.text((vx0 + 18 + vw / 2, vy0 + 25), VERSION, font=fv, fill=INK, anchor='mm')
fi = font(F_WAWA, 36)
d.text((W / 2, HEAD_Y0 + 205), INTRO, font=fi, fill=(112, 88, 138), anchor='mm')
if not CHRISTMAS_LAYER:
    pumpkin(d, hx0 + 78, HEAD_Y1 - 58, 42)
    pumpkin(d, hx0 + 138, HEAD_Y1 - 38, 22, face=False)
    bat(d, hx1 - 110, HEAD_Y0 + 70, 46)
    bat(d, hx1 - 56, HEAD_Y0 + 120, 26)
star(d, hx1 - 72, HEAD_Y1 - 58, 12, (247, 190, 80))
star(d, hx1 - 108, HEAD_Y1 - 38, 7, (196, 170, 236))

# ---------- cards ----------
def card(img, cx, y, name, iid, t):
    x = int(cx - ICON / 2)
    shadow(img, (x, y, x + ICON, y + ICON), 24, off=(0, 6), blur=8, color=(60, 30, 80, 70))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([x - 7, y - 7, x + ICON + 7, y + ICON + 7], radius=29, fill=t['main'])
    d.rounded_rectangle([x - 3, y - 3, x + ICON + 3, y + ICON + 3], radius=26, fill=(255, 255, 255))
    ic = Image.open(f'{ROOT}/public/icons/equips/{iid}.png').convert('RGBA').resize((ICON, ICON), Image.LANCZOS)
    base = Image.new('RGBA', (ICON, ICON), (140, 70, 200, 255)); base.alpha_composite(ic)
    img.paste(base, (x, y), rmask(ICON, ICON, 22))
    px0 = int(cx - PLATE_W / 2); py0 = y + ICON - 8
    shadow(img, (px0, py0, px0 + PLATE_W, py0 + PLATE_H), 21, off=(0, 4), blur=5, color=(60, 30, 80, 50))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([px0, py0, px0 + PLATE_W, py0 + PLATE_H], radius=21, fill=(255, 255, 255), outline=t['main'], width=3)
    f = fit(F_YUAN, name, PLATE_W - 22, 22)
    d.text((cx, py0 + PLATE_H / 2 + 1), name, font=f, fill=INK, anchor='mm')

# ---------- bands ----------
for t, rows, by in zip(TIERS, PLANS, BAND_Y):
    bh = band_h(rows)
    shadow(img, (BX0, by, BX1, by + bh), 40, off=(0, 10), blur=16)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([BX0, by, BX1, by + bh], radius=40, fill=t['main'])
    g = vgrad(BX1 - BX0 - 12, bh - 12, t['top'], t['bot'])
    img.paste(g, (BX0 + 6, by + 6), rmask(BX1 - BX0 - 12, bh - 12, 35))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([BX0 + 14, by + 14, BX1 - 14, by + bh - 14], radius=28, outline=(255, 255, 255), width=2)
    # tier badge + description
    lab = f"{t['tag']} {t['name']}"
    flab = font(F_HAIBAO, 40)
    lw = text_w(flab, lab) + 74
    lx0 = BX0 + 40
    d.rounded_rectangle([lx0, by - 28, lx0 + lw, by + 30], radius=29, fill=t['main'], outline=(255, 255, 255), width=4)
    d.text((lx0 + lw / 2, by + 2), lab, font=flab, fill=(255, 255, 255), anchor='mm', stroke_width=2, stroke_fill=t['dark'])
    star(d, lx0 + 22, by + 1, 9, (255, 255, 255)); star(d, lx0 + lw - 22, by + 1, 9, (255, 255, 255))
    fd = font(F_WAWA, 32)
    dw = text_w(fd, t['desc'])
    d.rounded_rectangle([lx0 + lw + 16, by - 22, lx0 + lw + 16 + dw + 36, by + 24], radius=23, fill=(255, 252, 246), outline=t['main'], width=3)
    d.text((lx0 + lw + 34, by + 1), t['desc'], font=fd, fill=t['dark'], anchor='lm')
    # rows
    for r, row in enumerate(rows):
        used = sum(slots_of(c) for c in row)
        slot = ROW_WIDTH / max(PER_ROW, used)
        x_slot = (W - used * slot) / 2        # centre partial rows
        cy0 = by + BAND_PAD_T + r * PITCH
        for cell in row:
            if cell[0] == 'item':
                card(img, x_slot + slot / 2, cy0, cell[1], cell[2], t); x_slot += slot
            else:
                _, gname, gitems = cell
                n = len(gitems)
                gx0, gx1 = x_slot + 14, x_slot + n * slot - 14
                gy0, gy1 = cy0 - 34, cy0 + CARD_H + 18
                ov = Image.new('RGBA', img.size, (0, 0, 0, 0)); od = ImageDraw.Draw(ov)
                od.rounded_rectangle([gx0, gy0, gx1, gy1], radius=26, fill=(255, 255, 255, 120), outline=t['main'] + (255,), width=4)
                for k in range(int(gx0) + 30, int(gx1) - 30, 18):    # dashed inner line
                    od.line([(k, gy1 - 9), (k + 9, gy1 - 9)], fill=t['main'] + (120,), width=2)
                img.alpha_composite(ov)
                d = ImageDraw.Draw(img)
                fg = font(F_HAIBAO, 32); gw = text_w(fg, gname)
                gcx = (gx0 + gx1) / 2
                d.rounded_rectangle([gcx - gw / 2 - 46, gy0 - 22, gcx + gw / 2 + 46, gy0 + 22], radius=22, fill=(255, 252, 246), outline=t['main'], width=3)
                d.text((gcx, gy0 + 1), gname, font=fg, fill=t['dark'], anchor='mm')
                for side in (-1, 1):
                    cx = gcx + side * (gw / 2 + 24)
                    if CHRISTMAS_LAYER:
                        star(d, cx, gy0, 10, t['dark'])
                    else:
                        bat(d, cx, gy0, 15, t['dark'])
                for gi, (gn, gid) in enumerate(gitems):
                    card(img, x_slot + slot / 2 + gi * slot, cy0, gn, gid, t)
                x_slot += n * slot

# ---------- footer ----------
d = ImageDraw.Draw(img)
fe = font(F_EN, 30); fz = font(F_HAIBAO, 36)
w1 = text_w(fe, SIGN[0]) + 6; w2 = text_w(fz, SIGN[1])
x0 = BX1 - w1 - w2; base = FOOT_Y + 36
for s, f, dx in ((SIGN[0], fe, 0), (SIGN[1], fz, w1)):
    d.text((x0 + dx, base), s, font=f, fill=(255, 255, 255), stroke_width=6, stroke_fill=(255, 255, 255), anchor='ls')
for s, f, dx in ((SIGN[0], fe, 0), (SIGN[1], fz, w1)):
    d.text((x0 + dx, base), s, font=f, fill=(124, 78, 196), anchor='ls')
if CHRISTMAS_LAYER:
    img.save(sys.stdout.buffer, format='PNG')
else:
    pumpkin(d, x0 - 36, base - 14, 20)
    out = os.path.expanduser(OUT)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.convert('RGB').save(out)
    print('saved', out, img.size)
