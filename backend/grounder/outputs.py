"""Model response -> result: blocks, pixel coordinates, labels, count, status, mask files.

The parsing rules follow `wevisone_vl.visualization.parse_predictions` (pinned commit). It is
re-implemented here because that module imports `supervision` and the package imports torch,
which test machines and the app image do not have. Differences: blocks are kept in order, empty ones too
(`<box>none</box>`), so labels can be matched to categories by position; and a following `<ref>`
ends a block without being consumed.
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image

REF_RE = re.compile(
    r"<ref>(.*?)</ref>\s*<(box|point|polygon)>(.*?)(</(?:box|point|polygon)>|(?=<ref>)|$)",
    re.DOTALL | re.IGNORECASE,
)
COORD_RE = re.compile(r"<(\d{1,4})>")
OBJ_RE = re.compile(r"<OBJ>", re.IGNORECASE)
COUNT_RE = re.compile(r"Total number:\s*(\d+)", re.IGNORECASE)
TAG_RE = re.compile(r"<[^>]+>")
SIMILAR_LABEL = "비슷한 물체"


@dataclass
class Block:
    """One `<ref>label</ref><box|point>…` block of the response, coordinates in pixels."""

    label: str
    boxes: list[list[int]] = field(default_factory=list)
    points: list[list[int]] = field(default_factory=list)
    has_obj: list[bool] = field(
        default_factory=list
    )  # per box: followed by <OBJ> (has a mask)
    closed: bool = True


def clean(text: str) -> str:
    return (text or "").split("<|im_end|>", 1)[0].split("<|endoftext|>", 1)[0]


def to_px(v: int, size: int) -> int:
    """0–1000 grid value -> pixel, rounded and clipped to [0, size]."""
    return max(0, min(size, round(v / 1000 * size)))


def parse_blocks(
    text: str, width: int, height: int, truncated: bool = False
) -> list[Block]:
    """All blocks in order. When the output was cut, a last block without its closing tag is dropped."""
    blocks = []
    for m in REF_RE.finditer(clean(text)):
        label, shape, body, end = m.groups()
        kind = shape.lower()
        step = 2 if kind == "point" else 4
        b = Block(label=label.strip() or "object", closed=end.startswith("</"))
        for segment in body.split(","):
            values = [int(v) for v in COORD_RE.findall(segment)]
            obj = bool(OBJ_RE.search(segment))
            for off in range(0, len(values) - step + 1, step):
                c = values[off : off + step]
                if step == 2:
                    b.points.append([to_px(c[0], width), to_px(c[1], height)])
                    continue
                if c[2] <= c[0] or c[3] <= c[1]:
                    continue
                b.boxes.append(
                    [
                        to_px(c[0], width),
                        to_px(c[1], height),
                        to_px(c[2], width),
                        to_px(c[3], height),
                    ]
                )
                b.has_obj.append(obj)
        blocks.append(b)
    if truncated and blocks and not blocks[-1].closed:
        blocks.pop()
    return blocks


def _norm(s: str) -> str:
    return "".join(s.split()).casefold()


def match_category(label: str, categories: list[str]) -> str | None:
    """Exact (ignoring spaces and case), then containment; None when nothing fits."""
    lab = _norm(label)
    for c in categories:
        if _norm(c) == lab:
            return c
    for c in categories:
        if lab and _norm(c) and (_norm(c) in lab or lab in _norm(c)):
            return c
    return None


def assign_labels(
    blocks: list[Block],
    task: str,
    query: str | None,
    categories: list[str] | None,
    truncated: bool = False,
) -> list[str]:
    """The label returned for each block.

    ocr, caption: the model's label (ocr: the recognised text).
    similar: one fixed Korean label (the model writes e.g. "object 1: Dog").
    categories (detect, point): the model writes one block per category in the given order, so
    blocks are matched by position when the counts agree (also the first blocks of a cut output);
    otherwise by text, and a block that fits no category keeps the model's label.
    single query (refer, segment, matte, count, point with query): the query.
    """
    if task in ("ocr", "caption"):
        return [b.label for b in blocks]
    if task == "similar":
        return [SIMILAR_LABEL] * len(blocks)
    if categories:
        if len(blocks) == len(categories) or (
            truncated and len(blocks) < len(categories)
        ):
            return list(categories[: len(blocks)])
        return [match_category(b.label, categories) or b.label for b in blocks]
    return [query or b.label for b in blocks]


def build_items(blocks: list[Block], labels: list[str]) -> list[dict]:
    """Merge blocks with the same label; drop empty ones. mask_index: the engine's mask per box (or None)."""
    items: dict[str, dict] = {}
    n_mask = 0
    for b, label in zip(blocks, labels):
        it = items.setdefault(
            label, {"label": label, "boxes": [], "points": [], "mask_index": []}
        )
        it["points"].extend(b.points)
        for box, obj in zip(b.boxes, b.has_obj):
            it["boxes"].append(box)
            it["mask_index"].append(n_mask if obj else None)
            n_mask += obj
    return [it for it in items.values() if it["boxes"] or it["points"]]


def count_of(text: str, items: list[dict]) -> int:
    """`Total number: N` when present, else the number of boxes and points (demo/app.py extract_count)."""
    m = COUNT_RE.search(clean(text))
    if m:
        return int(m.group(1))
    return sum(len(it["boxes"]) + len(it["points"]) for it in items)


def caption_text(text: str) -> str:
    """The sentence without tags (the text inside <ref> stays)."""
    return re.sub(r"\s+", " ", TAG_RE.sub("", clean(text))).strip()


def status_of(task: str, text: str, blocks: list[Block], truncated: bool) -> str:
    if truncated:
        return "truncated"
    if (
        task != "caption"
        and not blocks
        and not (task == "count" and COUNT_RE.search(clean(text)))
    ):
        return "invalid_output"
    return "ok"


def write_masks(
    out_dir: Path,
    rel_dir: str,
    image: Image.Image,
    masks: list,
    items: list[dict],
    task: str,
    threshold: float,
) -> dict:
    """Instance PNGs (8-bit grey), the combined alpha and the RGBA cutout.

    segment: probability >= threshold -> 255, else 0. matte: probability as alpha.
    Combined alpha: 1 - prod(1 - a_i) over the written instance PNGs, so overlapping people keep no
    dark line between them; one instance, or segment's 0/255, gives the same as the max.
    Sets item["mask_files"] in box order; returns {"alpha": path, "cutout": path} (paths under the data root).
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    rest = np.ones((image.height, image.width), dtype=np.float64)
    for it in items:
        files = []
        for idx in it.pop("mask_index"):
            if idx is None or idx >= len(masks):
                files.append(None)
                continue
            prob = np.clip(np.asarray(masks[idx], dtype=np.float32), 0.0, 1.0)
            m = (
                np.where(prob >= threshold, 255, 0).astype(np.uint8)
                if task == "segment"
                else np.uint8(prob * 255)
            )
            name = f"mask_{idx:03d}.png"
            Image.fromarray(m).save(out_dir / name)
            rest *= 1.0 - m / 255.0
            files.append(f"{rel_dir}/{name}")
        it["mask_files"] = files
    alpha = np.rint((1.0 - rest) * 255.0).astype(np.uint8)
    Image.fromarray(alpha).save(out_dir / "alpha.png")
    rgba = np.dstack((np.asarray(image.convert("RGB"), dtype=np.uint8), alpha))
    Image.fromarray(rgba).save(out_dir / "cutout.png")
    return {"alpha": f"{rel_dir}/alpha.png", "cutout": f"{rel_dir}/cutout.png"}
