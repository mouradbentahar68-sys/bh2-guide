#!/usr/bin/env python3
"""Build the guide editor's WebP icon library and JSON index.

Run with:
    python3 guide-studio/scripts/build-icon-library.py

Requires Pillow. Source files are read-only; outputs go to guide-studio/web.
"""

from __future__ import annotations

import json
import locale
import sys
from collections import Counter
from pathlib import Path
from typing import Any

from PIL import Image


PROJECT_ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = PROJECT_ROOT / "public" / "icons" / "equips"
SOURCE_INDEX = PROJECT_ROOT / "public" / "data" / "merged.json"
ICON_DIR = PROJECT_ROOT / "guide-studio" / "web" / "assets" / "icons"
OUTPUT_INDEX = PROJECT_ROOT / "guide-studio" / "web" / "data" / "icon-index.json"
CHARACTER_INDEX = PROJECT_ROOT / "guide-studio" / "data" / "characters.json"
MISSING_INDEX = PROJECT_ROOT / "guide-studio" / "data" / "missing-icons.json"
SKILL_INDEX = PROJECT_ROOT / "guide-studio" / "data" / "skills.json"
LINK_INDEX = PROJECT_ROOT / "guide-studio" / "data" / "links.json"
TAG_INDEX = PROJECT_ROOT / "guide-studio" / "data" / "tags.json"

MAX_EDGE = 96
WEBP_QUALITY = 78
WEBP_METHOD = 6
INDEX_FIELDS = (
    "key",
    "title",
    "type",
    "baseType",
    "rarity",
    "img",
    "seriesText",
    "damageType",
    "url",
    "search",
)


def icon_key(value: Any) -> str:
    """Match public/app.js: pad short IDs to three digits; 0 has no icon."""
    raw = "" if value is None else str(value)
    if not raw or raw == "0":
        return ""
    return raw.rjust(3, "0") if len(raw) < 4 else raw


def safe_key(value: Any) -> bool:
    raw = "" if value is None else str(value)
    return bool(raw) and raw not in {".", ".."} and Path(raw).name == raw


def rarity_rank(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return float("-inf")


def configure_chinese_collation() -> bool:
    """Use Chinese collation when available, with a deterministic fallback."""
    for candidate in ("zh_CN.UTF-8", "zh_CN.GB2312"):
        try:
            locale.setlocale(locale.LC_COLLATE, candidate)
            return True
        except locale.Error:
            continue
    locale.setlocale(locale.LC_COLLATE, "C")
    return False


def convert_icon(source: Path, destination: Path) -> None:
    """Preserve alpha and aspect ratio, shrinking only when needed."""
    temporary = destination.with_name(f".{destination.name}.tmp")
    try:
        with Image.open(source) as opened:
            image = opened.convert("RGBA")
        if image.width <= 0 or image.height <= 0:
            raise ValueError("image has invalid dimensions")
        if max(image.size) > MAX_EDGE:
            image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
        image.save(
            temporary,
            format="WEBP",
            quality=WEBP_QUALITY,
            method=WEBP_METHOD,
        )
        temporary.replace(destination)
    finally:
        image = None
        temporary.unlink(missing_ok=True)


def main() -> int:
    if not SOURCE_INDEX.is_file() or not SOURCE_DIR.is_dir():
        raise FileNotFoundError("Source index or icon directory is missing")

    with SOURCE_INDEX.open(encoding="utf-8") as handle:
        rows = json.load(handle)
    if not isinstance(rows, list):
        raise ValueError("merged.json must contain a top-level array")

    sources = {path.stem: path for path in SOURCE_DIR.iterdir() if path.is_file() and path.suffix == ".png"}
    selected: dict[str, dict[str, Any]] = {}
    missing_keys: set[str] = set()
    no_icon_rows = 0
    invalid_rows = 0
    unsafe_keys = 0
    duplicate_rows = 0

    for position, row in enumerate(rows):
        if not isinstance(row, dict):
            invalid_rows += 1
            continue
        key = icon_key(row.get("img"))
        if not key:
            no_icon_rows += 1
            continue
        if not safe_key(key):
            unsafe_keys += 1
            continue
        if key not in sources:
            missing_keys.add(key)
            continue
        previous = selected.get(key)
        if previous is None:
            selected[key] = row
        else:
            duplicate_rows += 1
            if rarity_rank(row.get("rarity")) > rarity_rank(previous.get("rarity")):
                selected[key] = row

    ICON_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_INDEX.parent.mkdir(parents=True, exist_ok=True)

    total_bytes = 0
    for key in sorted(selected):
        row = selected[key]
        destination = ICON_DIR / f"{key}.webp"
        try:
            convert_icon(sources[key], destination)
        except Exception as error:
            raise RuntimeError(f"Failed to convert {sources[key].name}: {error}") from error
        total_bytes += destination.stat().st_size

    use_chinese_collation = configure_chinese_collation()

    def title_sort_key(entry: dict[str, Any]) -> tuple[Any, str]:
        title = "" if entry["title"] is None else str(entry["title"])
        transformed = locale.strxfrm(title) if use_chinese_collation else title
        return transformed, entry["key"]

    index: list[dict[str, Any]] = []
    for key, row in selected.items():
        mapped_img = icon_key(row.get("img"))
        entry = {
            "key": key,
            "title": row.get("title"),
            "type": row.get("type"),
            "baseType": row.get("baseType"),
            "rarity": row.get("rarity"),
            "img": mapped_img,
            "seriesText": row.get("seriesText"),
            "damageType": row.get("damageType"),
            "url": f"/assets/icons/{key}.webp",
            "search": " ".join(
                str(value)
                for value in (
                    row.get("title"),
                    row.get("seriesText"),
                    row.get("damageType"),
                    row.get("baseType"),
                    key,
                )
                if value is not None and str(value) != ""
            ),
        }
        index.append({field: entry[field] for field in INDEX_FIELDS})

    # 角色头像不是 merged.json 里的装备，单独从 data/characters.json 合并，
    # 这样重跑装备图标构建不会把角色条目冲掉。
    character_count = 0
    if CHARACTER_INDEX.is_file():
        try:
            characters = json.loads(CHARACTER_INDEX.read_text(encoding="utf-8")).get("characters", [])
        except Exception:
            characters = []
        existing_keys = {entry["key"] for entry in index}
        for record in characters:
            key = str(record.get("key", ""))
            if not key or key in existing_keys or not (ICON_DIR / f"{key}.webp").is_file():
                continue
            full = str(record.get("full") or key)
            short = str(record.get("short") or "")
            entry = {
                "key": key,
                "title": full,
                "type": "character",
                "baseType": "",
                "rarity": None,
                "img": key,
                "seriesText": "角色",
                "damageType": "",
                "url": f"/assets/icons/{key}.webp",
                "search": " ".join(value for value in (full, short, "角色", key) if value),
            }
            index.append({field: entry[field] for field in INDEX_FIELDS})
            existing_keys.add(key)
            character_count += 1

    # 主动/被动/Link 技能图标也合并，避免重建时丢失。
    skill_count = 0
    if SKILL_INDEX.is_file():
        try:
            skills = json.loads(SKILL_INDEX.read_text(encoding="utf-8")).get("skills", [])
        except Exception:
            skills = []
        existing_keys = {entry["key"] for entry in index}
        for record in skills:
            key = str(record.get("key", ""))
            if not key or key in existing_keys or not (ICON_DIR / f"{key}.webp").is_file():
                continue
            title = str(record.get("title") or key)
            short = str(record.get("short") or "")
            entry = {
                "key": key,
                "title": title,
                "type": "skill",
                "baseType": "",
                "rarity": None,
                "img": key,
                "seriesText": "技能",
                "damageType": "",
                "url": f"/assets/icons/{key}.webp",
                "search": " ".join(value for value in (title, short, "技能", key) if value),
            }
            index.append({field: entry[field] for field in INDEX_FIELDS})
            existing_keys.add(key)
            skill_count += 1

    # Link 图标也合并。
    link_count = 0
    if LINK_INDEX.is_file():
        try:
            links = json.loads(LINK_INDEX.read_text(encoding="utf-8")).get("links", [])
        except Exception:
            links = []
        existing_keys = {entry["key"] for entry in index}
        for record in links:
            key = str(record.get("key", ""))
            if not key or key in existing_keys or not (ICON_DIR / f"{key}.webp").is_file():
                continue
            title = str(record.get("name") or key)
            entry = {
                "key": key,
                "title": title,
                "type": "link",
                "baseType": "",
                "rarity": None,
                "img": key,
                "seriesText": "Link",
                "damageType": "",
                "url": f"/assets/icons/{key}.webp",
                "search": f"{title} Link {key}",
            }
            index.append({field: entry[field] for field in INDEX_FIELDS})
            existing_keys.add(key)
            link_count += 1

    # 条件标签图例也合并。
    tag_count = 0
    if TAG_INDEX.is_file():
        try:
            tags = json.loads(TAG_INDEX.read_text(encoding="utf-8")).get("tags", [])
        except Exception:
            tags = []
        existing_keys = {entry["key"] for entry in index}
        for record in tags:
            key = str(record.get("key", ""))
            if not key or key in existing_keys or not (ICON_DIR / f"{key}.webp").is_file():
                continue
            title = str(record.get("name") or key)
            entry = {
                "key": key,
                "title": title,
                "type": "tag",
                "baseType": "",
                "rarity": None,
                "img": key,
                "seriesText": "条件标签",
                "damageType": "",
                "url": f"/assets/icons/{key}.webp",
                "search": f"{title} 标签 {key}",
            }
            index.append({field: entry[field] for field in INDEX_FIELDS})
            existing_keys.add(key)
            tag_count += 1

    # 占位图标也从 missing-icons.json 合并，避免重建时把 16 个缺图条目冲掉。
    placeholder_count = 0
    if MISSING_INDEX.is_file():
        try:
            missing_entries = json.loads(MISSING_INDEX.read_text(encoding="utf-8")).get("entries", [])
        except Exception:
            missing_entries = []
        existing_keys = {entry["key"] for entry in index}
        for item in missing_entries:
            if item.get("status") != "placeholder":
                continue
            key = str(item.get("key", ""))
            if not key or key in existing_keys or not (ICON_DIR / f"{key}.webp").is_file():
                continue
            title = str(item.get("title") or "")
            entry = {
                "key": key,
                "title": title,
                "type": item.get("type") or "",
                "baseType": "",
                "rarity": item.get("rarity"),
                "img": key,
                "seriesText": "",
                "damageType": "",
                "url": f"/assets/icons/{key}.webp",
                "search": " ".join(value for value in (title, key, "缺图") if value),
            }
            record = {field: entry[field] for field in INDEX_FIELDS}
            record["placeholder"] = True
            index.append(record)
            existing_keys.add(key)
            placeholder_count += 1

    index.sort(key=title_sort_key)

    temporary_index = OUTPUT_INDEX.with_name(f".{OUTPUT_INDEX.name}.tmp")
    try:
        temporary_index.write_text(
            json.dumps(index, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        temporary_index.replace(OUTPUT_INDEX)
    finally:
        temporary_index.unlink(missing_ok=True)

    type_counts = Counter(str(entry["type"]) for entry in index)
    skipped_rows = no_icon_rows + invalid_rows + unsafe_keys
    summary = {
        "source_rows": len(rows),
        "index_entries": len(index),
        "character_entries": character_count,
        "skill_entries": skill_count,
        "link_entries": link_count,
        "tag_entries": tag_count,
        "placeholder_entries": placeholder_count,
        "webp_files": len(selected),
        "total_bytes": total_bytes,
        "type_counts": dict(sorted(type_counts.items())),
        "missing_png_keys": len(missing_keys),
        "missing_keys": sorted(missing_keys),
        "skipped_rows": skipped_rows,
        "no_icon_rows": no_icon_rows,
        "invalid_rows": invalid_rows,
        "unsafe_keys": unsafe_keys,
        "duplicate_rows_removed": duplicate_rows,
        "max_edge": MAX_EDGE,
        "quality": WEBP_QUALITY,
        "method": WEBP_METHOD,
        "chinese_collation": use_chinese_collation,
        "index_path": str(OUTPUT_INDEX),
        "icon_directory": str(ICON_DIR),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
