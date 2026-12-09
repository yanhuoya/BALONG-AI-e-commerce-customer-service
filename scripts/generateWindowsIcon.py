#!/usr/bin/env python3
"""Generate and validate a multi-size Windows ICO from the transparent brand PNG."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "src" / "UI" / "images" / "balong-logo.png"
DEFAULT_OUTPUT = ROOT / "src" / "UI" / "public" / "balong.ico"

# Explorer/taskbar request these sizes; 16/24/32 are the ones that previously
# looked square in the taskbar, 256 is used by the shell and electron-builder.
ICON_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
MASTER_SIZE = 1024
CONTENT_SIZE = 864


def render(source: Image.Image) -> Image.Image:
    logo = source.convert("RGBA")
    visible = logo.getchannel("A").point(lambda alpha: 255 if alpha >= 128 else 0)
    bounds = visible.getbbox()
    if not bounds:
        raise SystemExit("brand artwork has no visible content")
    logo = logo.crop(bounds)
    scale = CONTENT_SIZE / max(logo.size)
    size = (round(logo.width * scale), round(logo.height * scale))
    logo = logo.resize(size, Image.Resampling.LANCZOS)
    master = Image.new("RGBA", (MASTER_SIZE, MASTER_SIZE))
    master.alpha_composite(logo, ((MASTER_SIZE - size[0]) // 2, (MASTER_SIZE - size[1]) // 2))
    return master


def save_icon(master: Image.Image, output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    master.save(output, format="ICO", sizes=ICON_SIZES)


def check_icon(path: Path, preview_dir: Path | None = None) -> bool:
    """Assert all embedded sizes have transparent corners and visible artwork."""
    icon = Image.open(path)
    expected = {size for size in ICON_SIZES}
    actual = set(icon.info.get("sizes", []))
    if actual != expected:
        print(f"FAIL {path}: sizes {sorted(actual)} != {sorted(expected)}")
        return False
    if preview_dir:
        preview_dir.mkdir(parents=True, exist_ok=True)
    ok = True
    for width, height in ICON_SIZES:
        icon.size = (width, height)
        frame = icon.convert("RGBA")
        corners = [
            frame.getpixel((0, 0))[3],
            frame.getpixel((width - 1, 0))[3],
            frame.getpixel((0, height - 1))[3],
            frame.getpixel((width - 1, height - 1))[3],
        ]
        alpha_bytes = frame.getchannel("A").tobytes()
        transparent = alpha_bytes.count(0) * 100 // len(alpha_bytes)
        passed = corners == [0, 0, 0, 0] and max(alpha_bytes) == 255 and transparent >= 5
        ok = ok and passed
        print(
            f"{'PASS' if passed else 'FAIL'} {width}x{height}: corners={corners} "
            f"max_alpha={max(alpha_bytes)} transparent={transparent}%"
        )
        if preview_dir:
            frame.save(preview_dir / f"balong-{width}.png")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--check", action="store_true", help="validate an existing ICO")
    parser.add_argument("--preview-dir", type=Path, help="write rendered PNG previews")
    args = parser.parse_args()

    if args.check:
        return 0 if check_icon(args.output, args.preview_dir) else 1

    source = Image.open(args.source)
    master = render(source)
    save_icon(master, args.output)
    print(f"wrote {args.output} from {args.source} ({master.width}px master)")
    return 0 if check_icon(args.output, args.preview_dir) else 1


if __name__ == "__main__":
    sys.exit(main())
