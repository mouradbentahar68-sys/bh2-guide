#!/usr/bin/env python3
"""母版校准工具：把参考样张与当前渲染做 50% 叠加 / 并排 / 差分。

用法：
  /usr/local/bin/python3 guide-studio/scripts/compare-render.py \
    cache/guides/img/15875374a1105cd320469c22aa2d7492d5cf4d53.png \
    guide-studio/data/examples/shuiping-master.preview.png \
    --out-prefix /tmp/shuiping-compare
"""
import argparse
import os
import sys

from PIL import Image, ImageChops, ImageDraw


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("reference")
    parser.add_argument("render")
    parser.add_argument("--out-prefix", default="/tmp/guide-compare")
    args = parser.parse_args()

    reference = Image.open(args.reference).convert("RGB")
    render = Image.open(args.render).convert("RGB")
    if render.size != reference.size:
        render = render.resize(reference.size, Image.Resampling.LANCZOS)

    prefix = os.path.abspath(args.out_prefix)
    os.makedirs(os.path.dirname(prefix), exist_ok=True)

    blend = Image.blend(reference, render, 0.5)
    blend.save(f"{prefix}-blend.png")

    diff = ImageChops.difference(reference, render)
    amplified = diff.point(lambda value: min(255, value * 3))
    amplified.save(f"{prefix}-diff.png")

    half = (reference.width // 2, reference.height // 2)
    side = Image.new("RGB", (half[0] * 2 + 12, half[1] + 40), "#20242a")
    side.paste(reference.resize(half, Image.Resampling.LANCZOS), (0, 40))
    side.paste(render.resize(half, Image.Resampling.LANCZOS), (half[0] + 12, 40))
    draw = ImageDraw.Draw(side)
    draw.text((8, 12), "reference", fill="#ffffff")
    draw.text((half[0] + 20, 12), "render", fill="#ffffff")
    side.save(f"{prefix}-side.png")

    histogram = diff.convert("L").histogram()
    total = sum(histogram)
    mean = sum(index * count for index, count in enumerate(histogram)) / total
    print(f"mean_abs_diff={mean:.2f}")
    print(f"{prefix}-blend.png")
    print(f"{prefix}-diff.png")
    print(f"{prefix}-side.png")
    return 0


if __name__ == "__main__":
    sys.exit(main())
