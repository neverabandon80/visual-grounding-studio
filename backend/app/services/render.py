"""Result PNG for MCP: the image at most 1280px on the long side, with item numbers, boxes,
points and translucent masks drawn at the original coordinates times the scale."""

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from app.services import images

MAX_SIDE = 1280
MASK_OPACITY = 0.45
BOX_WIDTH = 3
POINT_RADIUS = 6
COLORS = [
    (230, 25, 75),
    (60, 180, 75),
    (0, 130, 200),
    (245, 130, 48),
    (145, 30, 180),
    (70, 240, 240),
    (240, 50, 230),
    (210, 245, 60),
]


def scale_for(width: int, height: int) -> float:
    return min(1.0, MAX_SIDE / max(width, height))


def _base(path: Path) -> tuple[Image.Image, float]:
    """The stored (already upright) image reduced to the drawing size, and the scale."""
    with images._decode_slots, Image.open(path) as im:
        s = scale_for(*im.size)
        size = (round(im.width * s), round(im.height * s))
        im.draft("RGB", size)  # JPEG decodes at a smaller size; other formats ignore it
        return im.convert("RGB").resize(size, Image.Resampling.BILINEAR), s


def render(image: Path, items: list[dict], masks: list[list[Path | None]]) -> bytes:
    """`items` are public result items (original pixels); `masks[i]` are item i's mask files."""
    out, s = _base(image)
    for i, paths in enumerate(masks):
        color = COLORS[i % len(COLORS)]
        for path in paths:
            if path is None:
                continue
            with Image.open(path) as m:
                alpha = m.convert("L").resize(out.size, Image.Resampling.BILINEAR)
            out.paste(
                color,
                (0, 0, *out.size),
                alpha.point(lambda v: round(v * MASK_OPACITY)),
            )
    draw = ImageDraw.Draw(out)
    font = ImageFont.load_default(14)
    for i, it in enumerate(items):
        color = COLORS[i % len(COLORS)]
        anchors = []
        for x1, y1, x2, y2 in it.get("boxes", []):
            box = (x1 * s, y1 * s, x2 * s, y2 * s)
            draw.rectangle(box, outline=color, width=BOX_WIDTH)
            anchors.append(box[:2])
        for x, y in it.get("points", []):
            r = POINT_RADIUS
            draw.ellipse(
                (x * s - r, y * s - r, x * s + r, y * s + r),
                fill=color,
                outline=(255, 255, 255),
                width=2,
            )
            anchors.append((x * s + r, y * s - r))
        if anchors:  # the item number (results order, from 1) at its first box or point
            label = str(i + 1)
            x, y = anchors[0]
            left, top, right, bottom = draw.textbbox((x, y), label, font=font)
            draw.rectangle((left - 2, top - 2, right + 2, bottom + 2), fill=color)
            draw.text((x, y), label, fill=(255, 255, 255), font=font)
    buf = BytesIO()
    out.save(buf, "PNG")
    return buf.getvalue()
