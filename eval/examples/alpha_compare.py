"""Two ways to combine a matte result's instance alphas, side by side. Pillow only; runs with the
backend environment:

  uv run --project backend python -I eval/examples/alpha_compare.py eval/examples/out/<id> ...
  --out DIR   output folder (default eval/examples/out/alpha)

Each folder is a run.py result with instance masks mask_*.png (8-bit alpha). "max" is the WeVisOne-VL
demo's combined_alpha; "union" is 1 - prod(1 - a_i), what the service does (people standing close
keep no dark line between them). A result with one instance is the same both ways and is only
reported.

Output: DIR/<id>.png (max | union | |union - max| x4, each panel at most 640px) and DIR/overlap.csv,
one row per result over the overlap pixels (two or more instances above 0): their count, the mean
of each way (0-255), how many stay below half (the dark line between people) each way, and the
largest difference.
"""

import argparse
import csv
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

PANEL = 640
GAP = 8
COLUMNS = (
    "id",
    "instances",
    "overlap_px",
    "max_mean",
    "union_mean",
    "max_below_half",
    "union_below_half",
    "diff_max",
)


def combine(alphas):
    """(max, union) of the 8-bit instance alphas."""
    top = alphas[0]
    rest = ImageChops.invert(alphas[0])
    for a in alphas[1:]:
        top = ImageChops.lighter(top, a)
        rest = ImageChops.multiply(rest, ImageChops.invert(a))
    return top, ImageChops.invert(rest)


def count(mask):
    """Pixels of a 0/255 mask that are 255."""
    return mask.histogram()[255]


def overlap_row(name, alphas):
    top, union = combine(alphas)
    hits = Image.new("L", top.size, 0)
    for a in alphas:
        hits = ImageChops.add(hits, a.point(lambda v: 1 if v else 0))
    overlap = hits.point(lambda v: 255 if v >= 2 else 0)
    n = count(overlap)

    def below(img):
        dark = img.point(lambda v: 255 if v < 128 else 0)
        return count(ImageChops.multiply(dark, overlap))

    row = {"id": name, "instances": len(alphas), "overlap_px": n}
    if n:
        row.update(
            max_mean=round(ImageStat.Stat(top, overlap).mean[0], 1),
            union_mean=round(ImageStat.Stat(union, overlap).mean[0], 1),
            max_below_half=below(top),
            union_below_half=below(union),
            diff_max=ImageChops.difference(union, top).getextrema()[1],
        )
    return row, top, union


def picture(top, union):
    diff = ImageChops.difference(union, top).point(lambda v: min(255, v * 4))
    panels = [p.copy() for p in (top, union, diff)]
    for p in panels:
        p.thumbnail((PANEL, PANEL))
    w, h = panels[0].size
    out = Image.new("L", (3 * w + 2 * GAP, h), 128)
    for i, p in enumerate(panels):
        out.paste(p, (i * (w + GAP), 0))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folders", nargs="+")
    ap.add_argument("--out", default="eval/examples/out/alpha")
    a = ap.parse_args()
    out = Path(a.out)
    rows = []
    for folder in map(Path, a.folders):
        alphas = [Image.open(p).convert("L") for p in sorted(folder.glob("mask_*.png"))]
        if len(alphas) < 2:
            print(f"{folder.name}: 인스턴스 {len(alphas)}개, 두 방식이 같아 건너뜀")
            continue
        row, top, union = overlap_row(folder.name, alphas)
        out.mkdir(parents=True, exist_ok=True)
        picture(top, union).save(out / f"{folder.name}.png")
        rows.append(row)
        print(row)
    if rows:
        with open(out / "overlap.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, COLUMNS)
            w.writeheader()
            w.writerows(rows)
    return 0


if __name__ == "__main__":
    sys.exit(main())
