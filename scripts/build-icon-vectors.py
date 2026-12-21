#!/usr/bin/env python3
"""Build a 9x8 grayscale fingerprint for the local equipment icons.

Run with the Python that has Pillow:
    /usr/local/bin/python3 scripts/build-icon-vectors.py

Output: public/data/icon-vectors.json
Each value is a base64 encoded 72-byte grayscale vector covering the central
80% of the icon. Keep the crop/resize in sync with imageVector() in
public/image-search.js.
"""
from pathlib import Path
import base64
import json

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "public" / "icons" / "equips"
OUT = ROOT / "public" / "data" / "icon-vectors.json"


def vector(path: Path) -> str:
    with Image.open(path) as im:
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (0, 0, 0))
        bg.paste(im, mask=im.getchannel("A"))
        w, h = bg.size
        im = bg.crop((int(w * 0.1), int(h * 0.1), int(w * 0.9), int(h * 0.9)))
        im = im.resize((9, 8), Image.Resampling.BOX).convert("L")
        return base64.b64encode(im.tobytes()).decode("ascii")


def main() -> None:
    files = sorted(ICONS.glob("*.png"))
    index = {p.stem: vector(p) for p in files}
    OUT.write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    print(f"{len(index)} icons -> {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
