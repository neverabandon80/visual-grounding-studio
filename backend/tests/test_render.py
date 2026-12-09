"""The MCP result PNG: drawn at original coordinates times the scale."""

from io import BytesIO

from PIL import Image

from app.services import render

RED, GREEN = render.COLORS[0], render.COLORS[1]


def draw(tmp_path, size, items, masks=None):
    path = tmp_path / "a.png"
    Image.new("RGB", size, (0, 0, 0)).save(path)
    png = render.render(path, items, masks or [[] for _ in items])
    return Image.open(BytesIO(png)).convert("RGB")


def test_scaled_to_long_side_and_coordinates(tmp_path):
    items = [
        {"label": "a", "boxes": [[200, 100, 600, 300]]},
        {"label": "b", "points": [[1000, 500]]},
    ]
    im = draw(tmp_path, (2000, 1000), items)
    assert im.size == (1280, 640)  # scale 0.64
    # The box (128, 64)-(384, 192): its right edge is drawn, inside and outside are not.
    assert im.getpixel((384, 128)) == RED
    assert im.getpixel((256, 128)) == (0, 0, 0)
    assert im.getpixel((392, 128)) == (0, 0, 0)
    # The point (640, 320).
    assert im.getpixel((640, 320)) == GREEN
    assert im.getpixel((660, 340)) == (0, 0, 0)


def test_small_image_not_enlarged(tmp_path):
    im = draw(tmp_path, (300, 200), [{"label": "a", "boxes": [[10, 10, 100, 100]]}])
    assert im.size == (300, 200)
    assert im.getpixel((100, 50)) == RED


def test_mask_is_translucent_and_scaled(tmp_path):
    mask = Image.new("L", (2000, 1000), 0)
    mask.paste(255, (1000, 0, 2000, 1000))  # right half
    mask.save(tmp_path / "m.png")
    im = draw(
        tmp_path,
        (2000, 1000),
        [{"label": "a", "boxes": []}],
        [[tmp_path / "m.png", None]],
    )
    blended = tuple(round(c * render.MASK_OPACITY) for c in RED)
    assert all(abs(a - b) <= 1 for a, b in zip(im.getpixel((960, 320)), blended))
    assert im.getpixel((320, 320)) == (0, 0, 0)


def test_portrait_scale(tmp_path):
    im = draw(tmp_path, (1000, 2560), [{"label": "a", "points": [[500, 1280]]}])
    assert im.size == (500, 1280)
    assert im.getpixel((250, 640)) == RED
