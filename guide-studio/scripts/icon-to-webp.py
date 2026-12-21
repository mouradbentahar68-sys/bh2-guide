#!/usr/bin/env python3
"""把一张 PNG/JPG/WebP 转成站点用的 96px WebP 图标（保持宽高比、保留透明）。"""
import sys

from PIL import Image

MAX_EDGE = 96
WEBP_QUALITY = 78
WEBP_METHOD = 6


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: icon-to-webp.py <source> <destination>", file=sys.stderr)
        return 2
    source, destination = sys.argv[1], sys.argv[2]
    with Image.open(source) as opened:
        image = opened.convert("RGBA")
    if image.width <= 0 or image.height <= 0:
        print("invalid image dimensions", file=sys.stderr)
        return 1
    if max(image.size) > MAX_EDGE:
        image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
    image.save(destination, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
    print(f"{image.width}x{image.height}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
