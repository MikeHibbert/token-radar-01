#!/usr/bin/env python3
"""Render the three radar views from the local dashboard with Playwright.

Run from the repository root after `main.ts` has written out/dashboard/ and
out/data.js. The screenshots are 1440x900 PNGs of the page itself; nothing is
composed or pasted in.
"""

from pathlib import Path
import sys

try:
    from playwright.sync_api import sync_playwright
except Exception as exc:  # pragma: no cover - reported plainly if absent
    print(f"render: Playwright is not importable here: {exc}", file=sys.stderr)
    sys.exit(1)

try:
    from PIL import Image
except Exception as exc:  # pragma: no cover
    print(f"render: Pillow is not importable here: {exc}", file=sys.stderr)
    sys.exit(1)

# WHY the palette step (29 Nov 2026): the detail view rendered at 532 KB against
# the terms' 512 KiB cap. The page is flat UI, so a 256-colour palette is a
# compression of the same pixels, not a redraw: it keeps every screenshot inside
# the cap the site enforces and costs nothing a reader can see.
def compact(path: Path) -> int:
    image = Image.open(path).convert("RGB")
    image.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(
        path, optimize=True
    )
    return path.stat().st_size

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "out" / "dashboard" / "index.html"
SHOTS = ROOT / "screenshots"
# The terms name the three files, and the three states must differ: the whole
# board, one protocol's detail, and the board with a filter actually applied
# (the 29 Nov rebuild shipped a third view of the unfiltered board under a
# different name and the looks-made row refused it).
VIEWS = [
    ("1-board.png", "?view=board"),
    ("2-detail.png", "?slug=sentora-curator"),
    ("3-filtered.png", "?watch=1&sort=implied"),
]


def main() -> int:
    if not PAGE.is_file():
        print(f"render: {PAGE} does not exist; run main.ts first", file=sys.stderr)
        return 1
    SHOTS.mkdir(parents=True, exist_ok=True)
    base = PAGE.as_uri()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=["--allow-file-access-from-files"])
        try:
            for name, query in VIEWS:
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                try:
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))
                    page.emulate_media(reduced_motion="reduce")
                    page.goto(base + query, wait_until="load")
                    page.wait_for_timeout(600)
                    if errors:
                        print(f"render: {name} raised {errors}", file=sys.stderr)
                        return 1
                    target = SHOTS / name
                    page.screenshot(path=str(target), type="png")
                    print(f"render: {name} {compact(target)} bytes")
                finally:
                    page.close()
        finally:
            browser.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
