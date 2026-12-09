"""The product app for the end-to-end tests: the built screen, a temporary data root and a fake
model server (in process), so no GPU and no /data/visualgrounding are needed.

    uv run --project ../backend python -I e2e/app_server.py <port> <dist folder>
"""

import os
import secrets
import sys
import tempfile
from pathlib import Path

import uvicorn
from PIL import Image

os.environ["STATIC_DIR"] = str(Path(sys.argv[2]).resolve())
# The MCP address the guide shows (and the upload address in the MCP tool description).
os.environ.setdefault("VISUALGROUNDING_PUBLIC_URL", f"http://127.0.0.1:{sys.argv[1]}")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

from app.main import app
from app.services import grounder_client, images

images.DATA_ROOT = tempfile.mkdtemp(prefix="vg-e2e-")
(Path(images.DATA_ROOT) / "files").mkdir()


async def model_state() -> str:
    return "loaded"


def box(
    size: tuple[int, int], fx1: float, fy1: float, fx2: float, fy2: float
) -> list[int]:
    w, h = size
    return [round(fx1 * w), round(fy1 * h), round(fx2 * w), round(fy2 * h)]


def point(size: tuple[int, int], fx: float, fy: float) -> list[int]:
    return [round(fx * size[0]), round(fy * size[1])]


def mask_files(image: Image.Image, boxes: list[list[int]]) -> tuple[list[str], dict]:
    """Instance masks white inside their box, the combined alpha and the cutout, as the model
    server writes them (paths under the data root)."""
    res = f"res_{secrets.token_hex(6)}"
    folder = Path(images.DATA_ROOT) / "files" / res
    folder.mkdir()
    alpha = Image.new("L", image.size)
    names = []
    for i, b in enumerate(boxes):
        m = Image.new("L", image.size)
        m.paste(255, tuple(b))
        alpha.paste(255, tuple(b))
        m.save(folder / f"mask_{i:03d}.png")
        names.append(f"files/{res}/mask_{i:03d}.png")
    alpha.save(folder / "alpha.png")
    cutout = image.convert("RGB")
    cutout.putalpha(alpha)
    cutout.save(folder / "cutout.png")
    return names, {
        "alpha": f"files/{res}/alpha.png",
        "cutout": f"files/{res}/cutout.png",
    }


async def ground(body: dict, timeout_s: float) -> dict:
    """A fixed answer per task, placed in fractions of the uploaded (upright) image."""
    with Image.open(Path(images.DATA_ROOT) / body["image"]) as im:
        image = im.copy()
    size = image.size
    task = body["task"]
    query = body.get("query")
    result = {
        "status": "ok",
        "task": task,
        "image": {"width": size[0], "height": size[1]},
        "found": True,
    }
    if task == "detect":
        items = [
            {"label": c, "boxes": [box(size, 0.05 + 0.3 * i, 0.1, 0.25 + 0.3 * i, 0.5)]}
            for i, c in enumerate(body["categories"])
        ]
    elif task == "point":
        labels = body.get("categories") or [query]
        items = [
            {"label": c, "points": [point(size, 0.2 + 0.3 * i, 0.5)]}
            for i, c in enumerate(labels)
        ]
    elif task == "count":
        if body.get("mode") == "point":
            items = [
                {
                    "label": query,
                    "points": [point(size, 0.2 + 0.3 * i, 0.3) for i in range(3)],
                }
            ]
        else:
            items = [
                {
                    "label": query,
                    "boxes": [
                        box(size, 0.05 + 0.3 * i, 0.2, 0.25 + 0.3 * i, 0.6)
                        for i in range(3)
                    ],
                }
            ]
        result["count"] = 3
    elif task == "ocr":
        items = [
            {"label": "COFFEE", "boxes": [box(size, 0.1, 0.1, 0.5, 0.3)]},
            {"label": "OPEN", "boxes": [box(size, 0.1, 0.5, 0.4, 0.7)]},
        ]
    elif task == "similar":
        items = [
            {
                "label": "비슷한 물체",
                "boxes": [box(size, 0.6, 0.1, 0.8, 0.4), box(size, 0.6, 0.5, 0.8, 0.9)],
            }
        ]
    elif task == "caption":
        items = [
            {"label": "소파", "boxes": [box(size, 0.1, 0.4, 0.6, 0.9)]},
            {"label": "램프", "boxes": [box(size, 0.7, 0.1, 0.9, 0.6)]},
        ]
        result["caption"] = "거실에 회색 소파와 키 큰 램프가 있습니다."
        result["translation"] = "ok"
    else:  # refer, segment, matte
        items = [{"label": query, "boxes": [box(size, 0.1, 0.2, 0.5, 0.6)]}]
        if task in ("segment", "matte"):
            items[0]["mask_files"], result["files"] = mask_files(
                image, items[0]["boxes"]
            )
    result.update(
        items=items,
        elapsed_ms=1840,
        prompt_used=f"prompt for {task}",
        raw_output=f"raw output of {task}",
    )
    return result


grounder_client.model_state = model_state
grounder_client.ground = ground

uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")
