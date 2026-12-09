"""POST /ground: per-task field rules, waiting limit, request deadline, response mapping."""

import asyncio
import logging
import os
import time
from pathlib import Path
from typing import Annotated, Literal

from fastapi.concurrency import run_in_threadpool
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from app.errors import ApiError
from app.services import grounder_client, images

log = logging.getLogger("app.ground")

MAX_WAITING = int(os.environ.get("VG_MAX_WAITING", "4"))
REQUEST_TIMEOUT_S = float(os.environ.get("VG_REQUEST_TIMEOUT", "180"))

OPTIONS = ("query", "categories", "mode", "reference_boxes", "mask_threshold")
ALLOWED = {
    "refer": {"query"},
    "detect": {"categories"},
    "point": {"categories", "query"},
    "count": {"query", "mode"},
    "ocr": {"query"},
    "segment": {"query", "mask_threshold"},
    "matte": {"query"},
    "similar": {"reference_boxes"},
    "caption": set(),
}
REQUIRED = {
    "refer": "query",
    "detect": "categories",
    "count": "query",
    "segment": "query",
    "matte": "query",
    "similar": "reference_boxes",
}

_in_flight = 0  # admitted and not finished (uvicorn runs one worker)
_turn = asyncio.Semaphore(1)  # one call at a time, in arrival order
_calls: set[asyncio.Task] = set()  # keeps calls alive after their request timed out


class GroundRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    image_id: str | None = None
    image_url: str | None = None
    task: Literal[
        "refer",
        "detect",
        "point",
        "count",
        "ocr",
        "segment",
        "matte",
        "similar",
        "caption",
    ]
    query: str | None = Field(None, min_length=1, max_length=300)
    categories: list[Annotated[str, Field(min_length=1, max_length=60)]] | None = Field(
        None, min_length=1, max_length=20
    )
    mode: Literal["box", "point"] | None = None
    reference_boxes: (
        list[Annotated[list[float], Field(min_length=4, max_length=4)]] | None
    ) = Field(None, min_length=1, max_length=5)
    mask_threshold: float | None = Field(None, ge=0.05, le=0.95)


def queue_length() -> int:
    return _in_flight


def _invalid(message: str) -> ApiError:
    return ApiError(400, "INVALID_REQUEST", message)


def check_fields(req: GroundRequest) -> None:
    """The combinations a schema cannot express (openapi GroundRequest)."""
    if (req.image_id is None) == (req.image_url is None):
        raise _invalid("image_id와 image_url 중 하나만 주어야 합니다.")
    given = {name for name in OPTIONS if getattr(req, name) is not None}
    unused = given - ALLOWED[req.task]
    if unused:
        raise _invalid(
            f"{req.task}에 쓰지 않는 필드입니다: {', '.join(sorted(unused))}"
        )
    needed = REQUIRED.get(req.task)
    if needed and needed not in given:
        raise _invalid(f"{req.task}에는 {needed}가 필요합니다.")
    if req.task == "point" and len(given) != 1:
        raise _invalid("point에는 categories와 query 중 하나만 주어야 합니다.")
    if (req.query is not None and not req.query.strip()) or any(
        not c.strip() for c in req.categories or []
    ):
        raise _invalid("질의가 비어 있습니다.")
    if any(
        not (0 <= b[0] < b[2] and 0 <= b[1] < b[3]) for b in req.reference_boxes or []
    ):
        raise _invalid(
            "reference_boxes는 [x1, y1, x2, y2]이고 x1 < x2, y1 < y2여야 합니다."
        )


def _check_boxes_fit(rel: str, boxes: list[list[float]]) -> None:
    """Stored images are already upright, so the header size is the coordinate frame."""
    with Image.open(Path(images.DATA_ROOT) / rel) as im:
        width, height = im.size
    if any(b[2] > width or b[3] > height for b in boxes):
        raise _invalid("reference_boxes가 이미지 밖에 있습니다.")


async def _input_image(req: GroundRequest) -> tuple[str, str]:
    """The image id and its path relative to the data root."""
    image_id = req.image_id
    if req.image_url is not None:
        image_id = (await images.fetch_url(req.image_url))["image_id"]
    rel = images.image_path(image_id)
    if req.reference_boxes:
        await run_in_threadpool(_check_boxes_fit, rel, req.reference_boxes)
    return image_id, rel


async def _call(body: dict) -> dict:
    """Holds the turn until the model server answers, even if the request has timed out:
    the model server cannot cancel, so the next call must not start behind it."""
    global _in_flight
    try:
        return await grounder_client.ground(body, REQUEST_TIMEOUT_S)
    finally:
        _turn.release()
        _in_flight -= 1


def _item(it: dict) -> dict:
    out = {"label": it["label"]}
    for name in ("boxes", "points"):
        if name in it:
            out[name] = it[name]
    if "mask_files" in it:
        out["mask_urls"] = [f and images.file_url(f) for f in it["mask_files"]]
    return out


def _public(raw: dict, req: GroundRequest, image_id: str, waited_ms: int) -> dict:
    """openapi GroundResult from the model server's response; other fields are dropped."""
    try:
        result = {
            "status": raw["status"],
            "task": raw["task"],
            "image": {
                "image_id": image_id,
                "width": raw["image"]["width"],
                "height": raw["image"]["height"],
            },
            "found": raw["found"],
            "items": [_item(it) for it in raw["items"]],
            "elapsed_ms": raw["elapsed_ms"],
            "waited_ms": waited_ms,
            "prompt_used": raw["prompt_used"],
            "raw_output": raw["raw_output"],
        }
        for name in ("count", "caption", "translation"):
            if name in raw:
                result[name] = raw[name]
        if "files" in raw:
            result["files"] = {
                "alpha_url": images.file_url(raw["files"]["alpha"]),
                "cutout_url": images.file_url(raw["files"]["cutout"]),
            }
    except (KeyError, TypeError, ValueError) as e:
        log.exception("model server response not understood")
        raise ApiError(
            502, "MODEL_ERROR", "모델 서버 응답을 해석하지 못했습니다."
        ) from e
    query = ", ".join(req.categories) if req.categories else req.query
    if query is not None:
        result["query"] = query
    return result


async def ground(req: GroundRequest) -> dict:
    global _in_flight
    check_fields(req)
    if _in_flight > MAX_WAITING:  # the one being processed + MAX_WAITING
        raise ApiError(
            429, "BUSY", "기다리는 요청이 많습니다. 잠시 뒤 다시 시도해 주세요."
        )
    _in_flight += 1
    handed_over = False
    try:
        async with asyncio.timeout(REQUEST_TIMEOUT_S):
            image_id, rel = await _input_image(req)
            wait_started = time.monotonic()
            await _turn.acquire()
            waited_ms = int((time.monotonic() - wait_started) * 1000)
            body = {"image": rel, "task": req.task}
            body |= {n: getattr(req, n) for n in OPTIONS if getattr(req, n) is not None}
            call = asyncio.create_task(_call(body))
            handed_over = True
            _calls.add(call)
            call.add_done_callback(_calls.discard)
            raw = await asyncio.shield(call)
    except TimeoutError as e:
        log.warning("ground timed out: task=%s", req.task)
        raise ApiError(
            504, "TIMEOUT", "요청 제한 시간 안에 처리하지 못했습니다."
        ) from e
    finally:
        if not handed_over:
            _in_flight -= 1
    return _public(raw, req, image_id, waited_ms)
