#!/usr/bin/env python3
"""生成「星灵节奏榜」横版母版的霜蓝背景（2560×1440，无人物、无版权素材）。"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter

W = int(os.environ.get("GUIDE_BG_W", "2560"))
H = int(os.environ.get("GUIDE_BG_H", "1440"))
OUT = os.environ.get(
    "GUIDE_BG_OUT",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "templates", "assets", "frost-bg.png"),
)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient():
    top = (245, 251, 254)
    bottom = (205, 229, 243)
    image = Image.new("RGB", (W, H))
    draw = ImageDraw.Draw(image)
    for y in range(H):
        draw.line([(0, y), (W, y)], fill=lerp(top, bottom, y / H))
    return image


def glow(image, cx, cy, radius, color, alpha):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    steps = 26
    for index in range(steps, 0, -1):
        r = radius * index / steps
        a = int(alpha * (1 - index / steps) ** 1.7)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*color, a))
    layer = layer.filter(ImageFilter.GaussianBlur(40))
    image.alpha_composite(layer)


def diamonds(image):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for row in range(-2, 26):
        for col in range(-2, 40):
            x = col * 96 + (48 if row % 2 else 0)
            y = row * 66
            size = 16
            draw.polygon(
                [(x, y - size), (x + size, y), (x, y + size), (x - size, y)],
                outline=(255, 255, 255, 26),
            )
    layer = layer.filter(ImageFilter.GaussianBlur(0.6))
    image.alpha_composite(layer)


def dashes(draw, points, width, color, dash=22, gap=16):
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        length = math.hypot(x2 - x1, y2 - y1)
        if length == 0:
            continue
        ux, uy = (x2 - x1) / length, (y2 - y1) / length
        position = 0.0
        while position < length:
            end = min(position + dash, length)
            draw.line(
                [(x1 + ux * position, y1 + uy * position), (x1 + ux * end, y1 + uy * end)],
                fill=color, width=width,
            )
            position = end + gap


def frame(image):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    margin_x = round(W * 0.034)
    margin_y = round(min(W, H) * 0.032)
    radius = round(min(W, H) * 0.032)
    left, top, right, bottom = margin_x, margin_y, W - margin_x, H - margin_y
    # 圆角虚线框（用直边 + 四段圆弧近似）
    dashes(draw, [(left + radius, top), (right - radius, top)], 5, (255, 255, 255, 210))
    dashes(draw, [(left + radius, bottom), (right - radius, bottom)], 5, (255, 255, 255, 210))
    dashes(draw, [(left, top + radius), (left, bottom - radius)], 5, (255, 255, 255, 210))
    dashes(draw, [(right, top + radius), (right, bottom - radius)], 5, (255, 255, 255, 210))
    for cx, cy, start in [
        (left + radius, top + radius, 180), (right - radius, top + radius, 270),
        (right - radius, bottom - radius, 0), (left + radius, bottom - radius, 90),
    ]:
        for angle in range(start, start + 90, 10):
            a = math.radians(angle)
            draw.arc([cx - radius, cy - radius, cx + radius, cy + radius], angle, angle + 6, fill=(255, 255, 255, 210), width=5)
    # 四角科技角标
    arm = round(min(W, H) * 0.024)
    for cx, cy, sx, sy in [(left, top, 1, 1), (right, top, -1, 1), (right, bottom, -1, -1), (left, bottom, 1, -1)]:
        draw.line([(cx + sx * arm, cy), (cx + sx * 14, cy)], fill=(255, 255, 255, 235), width=7)
        draw.line([(cx, cy + sy * arm), (cx, cy + sy * 14)], fill=(255, 255, 255, 235), width=7)
        draw.line([(cx + sx * 20, cy + sy * 6), (cx + sx * 6, cy + sy * 20)], fill=(255, 255, 255, 200), width=5)
    # 左下装饰条
    base = H - round(H * 0.067)
    for index in range(5 if os.environ.get("GUIDE_BG_STRIPES", "1") == "1" else 0):
        x = left + round(W * 0.022) + index * 34
        draw.rectangle([x, base, x + 18, base + 18], fill=(255, 255, 255, 150 + index * 12))
    image.alpha_composite(layer)


def main():
    image = gradient().convert("RGBA")
    glow(image, round(W * 0.15), round(H * 0.21), round(min(W, H) * 0.2), (255, 255, 255), 130)
    glow(image, round(W * 0.59), round(H * 0.15), round(min(W, H) * 0.24), (226, 244, 255), 110)
    glow(image, round(W * 0.82), round(H * 0.73), round(min(W, H) * 0.2), (255, 255, 255), 90)
    diamonds(image)
    # 斜向光带
    band = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(band)
    for offset in (-400, -120, 240, 520, 860):
        draw.polygon(
            [(offset, 0), (offset + 210, 0), (offset - 500, H), (offset - 710, H)],
            fill=(255, 255, 255, 16),
        )
    band = band.filter(ImageFilter.GaussianBlur(26))
    image.alpha_composite(band)
    frame(image)
    # 轻微暗角
    vignette = Image.new("L", (W, H), 0)
    vdraw = ImageDraw.Draw(vignette)
    vdraw.ellipse([-W * 0.18, -H * 0.28, W * 1.18, H * 1.28], fill=255)
    vignette = vignette.filter(ImageFilter.GaussianBlur(120))
    dark = Image.new("RGBA", (W, H), (70, 110, 140, 34))
    image = Image.composite(image, Image.alpha_composite(image, dark), vignette)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    image.convert("RGB").save(OUT, quality=92)
    print("saved", OUT, image.size)


if __name__ == "__main__":
    main()
