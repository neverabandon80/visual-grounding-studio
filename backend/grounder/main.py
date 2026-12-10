"""Model server (container grounder, internal only): loads WeVisOne-VL at startup, POST /internal/ground."""

import asyncio
import logging
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

from grounder import engine as eng
from grounder import outputs as out
from grounder import translate as tr

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("grounder")

DATA_ROOT = "/data/visualgrounding"
MAX_TOKENS = int(os.environ.get("VG_MAX_TOKENS", "4096"))
DECODER_BATCH_SIZE = int(os.environ.get("VG_DECODER_BATCH_SIZE", "4"))
# caption translator folder under models/; empty: not loaded
TRANSLATOR = os.environ.get("VG_TRANSLATOR", "Index-Translate-2B")

# loading | loaded | unavailable (GET /internal/health). The model state is the service's; without
# the translator the nine tasks still run and caption stays English.
state = {"model": "loading", "translator": "loading"}
engine = None
translator = None
# One worker: requests run one at a time, in arrival order (the queue is FIFO).
EXECUTOR = ThreadPoolExecutor(max_workers=1)


def load_translator() -> None:
    global translator
    if not TRANSLATOR:
        log.info("translator off (VG_TRANSLATOR is empty)")
        state["translator"] = "unavailable"
        return
    model_dir = os.path.join(DATA_ROOT, "models", TRANSLATOR)
    started = time.monotonic()
    try:
        translator = tr.load_translator(model_dir)
    except Exception:
        log.exception("translator load failed: %s", model_dir)
        state["translator"] = "unavailable"
        return
    state["translator"] = "loaded"
    log.info("translator loaded: %s in %.1fs", model_dir, time.monotonic() - started)


def load_model() -> None:
    """Load both models once (the translator second, same GPU); runs in a background thread so
    /internal/health answers meanwhile. `loaded` is set after the translator has been tried."""
    global engine
    model_dir = os.path.join(
        DATA_ROOT, "models", os.environ.get("VG_MODEL", "WeVisOne-VL-4B")
    )
    started = time.monotonic()
    try:
        engine = eng.load_engine(model_dir, DECODER_BATCH_SIZE)
    except Exception:
        log.exception("model load failed: %s", model_dir)
        state["model"] = "unavailable"
        state["translator"] = "unavailable"
        return
    log.info(
        "model loaded: %s in %.1fs (decoder_batch_size %d)",
        model_dir,
        time.monotonic() - started,
        DECODER_BATCH_SIZE,
    )
    load_translator()
    state["model"] = "loaded"


@asynccontextmanager
async def lifespan(_: FastAPI):
    threading.Thread(target=load_model, daemon=True).start()
    yield


app = FastAPI(lifespan=lifespan)


class GroundRequest(BaseModel):
    image: str = Field(description="path relative to the data root")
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
    query: str | None = None
    categories: list[str] | None = None
    mode: Literal["box", "point"] | None = None
    reference_boxes: list[list[float]] | None = None
    mask_threshold: float = Field(0.5, ge=0.05, le=0.95)


class Fail(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message})


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, e: RequestValidationError) -> JSONResponse:
    return error(400, "INVALID_REQUEST", f"요청 형식이 맞지 않습니다: {e.errors()}")


@app.exception_handler(Fail)
async def failed(_: Request, e: Fail) -> JSONResponse:
    return error(e.status, e.code, e.message)


def resolve_image(rel: str) -> Path:
    """Data-root-relative path -> real path. Absolute paths, `..` and links leading outside are refused."""
    p = Path(rel)
    if not rel or p.is_absolute() or ".." in p.parts:
        raise Fail(
            400,
            "INVALID_REQUEST",
            "이미지는 데이터 루트 기준 상대 경로로 주어야 합니다.",
        )
    root = Path(os.path.realpath(DATA_ROOT))
    real = Path(os.path.realpath(root / p))
    if not real.is_relative_to(root):
        raise Fail(400, "INVALID_REQUEST", "데이터 루트 밖의 경로입니다.")
    if not real.is_file():
        raise Fail(404, "IMAGE_NOT_FOUND", "이미지가 없습니다.")
    return real


def check_inputs(req: GroundRequest) -> None:
    """Only what the engine cannot run without; the full per-task check is the app's."""
    need = {
        "refer": req.query,
        "count": req.query,
        "segment": req.query,
        "matte": req.query,
        "detect": req.categories,
        "point": req.categories or req.query,
        "similar": req.reference_boxes,
    }
    if req.task in need and not need[req.task]:
        raise Fail(400, "INVALID_REQUEST", f"{req.task}에 필요한 입력이 없습니다.")


def open_image(path: Path) -> Image.Image:
    """EXIF rotation applied (the engine does not), RGB. Coordinates refer to this image."""
    try:
        with Image.open(path) as im:
            return ImageOps.exif_transpose(im).convert("RGB")
    except Exception as e:
        raise Fail(
            422, "INVALID_IMAGE", f"이미지를 열 수 없습니다: {type(e).__name__}"
        ) from e


def run(req: GroundRequest, path: Path) -> dict:
    """Runs on the single worker. Any engine failure ends this request only (MODEL_ERROR)."""
    image = open_image(path)
    args = eng.engine_args(
        req.task, req.query, req.categories, req.mode, req.reference_boxes
    )
    try:
        raw = eng.predict(engine, image, args, MAX_TOKENS)
        result = build_result(req, image, raw)
    except Exception as e:
        oom = eng.is_oom(e)
        log.exception(
            "ground failed: task=%s image=%s oom=%s", req.task, req.image, oom
        )
        eng.free_gpu()
        if oom:
            raise Fail(
                500,
                "MODEL_ERROR",
                "GPU 메모리가 모자라 이 요청을 처리하지 못했습니다(CUDA out of memory).",
            ) from None
        raise Fail(
            500, "MODEL_ERROR", f"모델 처리 중 오류가 났습니다: {type(e).__name__}"
        ) from None
    translate_ms = "-"
    if req.task == "caption":
        translate_ms = translate_caption(result)
        result["elapsed_ms"] += translate_ms  # both models' time
    n_masks = sum(len(it.get("mask_files", [])) for it in result["items"])
    log.info(
        "ground task=%s image=%s status=%s items=%d masks=%d tokens=%d elapsed_ms=%d gpu_peak_mib=%s "
        "decoder_batch_size=%d translate_ms=%s",
        req.task,
        req.image,
        result["status"],
        len(result["items"]),
        n_masks,
        raw.output_tokens,
        result["elapsed_ms"],
        raw.gpu_peak_mib,
        DECODER_BATCH_SIZE,
        translate_ms,
    )
    return result


def translate_caption(result: dict) -> int:
    """Korean caption sentence and labels in place. On any failure both stay English
    (`translation: failed`); the English output stays in raw_output. Returns milliseconds."""
    started = time.perf_counter()
    result["translation"] = "failed"
    if translator is not None:
        labels = [it["label"] for it in result["items"]]
        try:
            caption, ko_labels = translator(result.get("caption", ""), labels)
        except tr.TranslationFailed as e:
            log.warning("translation failed: %s", e)
        except Exception:  # GPU memory or any model error: this caption stays English
            log.exception("translation failed")
            eng.free_gpu()
        else:
            result["caption"] = caption
            for it, label in zip(result["items"], ko_labels, strict=True):
                it["label"] = label
            result["translation"] = "ok"
    return int((time.perf_counter() - started) * 1000)


def build_result(req: GroundRequest, image: Image.Image, raw: eng.Raw) -> dict:
    truncated = raw.output_tokens >= MAX_TOKENS
    blocks = out.parse_blocks(raw.response, image.width, image.height, truncated)
    status = out.status_of(req.task, raw.response, blocks, truncated)
    items = []
    if status != "invalid_output":
        labels = out.assign_labels(
            blocks, req.task, req.query, req.categories, truncated
        )
        items = out.build_items(blocks, labels)
    res = {
        "status": status,
        "task": req.task,
        "image": {"width": image.width, "height": image.height},
        "found": bool(items),
    }
    if req.task == "count":
        res["count"] = out.count_of(raw.response, items)
    if req.task == "caption":
        res["caption"] = out.caption_text(raw.response)
    if req.task in ("segment", "matte") and raw.masks and items:
        rel_dir = f"files/res_{uuid.uuid4().hex[:12]}"
        res["files"] = out.write_masks(
            Path(DATA_ROOT) / rel_dir,
            rel_dir,
            image,
            raw.masks,
            items,
            req.task,
            req.mask_threshold,
        )
    for it in items:
        it.pop("mask_index", None)
    res.update(
        items=items,
        elapsed_ms=raw.elapsed_ms,
        prompt_used=raw.prompt,
        raw_output=raw.response,
    )
    return res


@app.get("/internal/health")
def internal_health() -> dict:
    return {"model": state["model"], "translator": state["translator"]}


@app.post("/internal/ground")
async def ground(req: GroundRequest) -> dict:
    if state["model"] != "loaded":
        raise Fail(
            503, "MODEL_NOT_READY", "모델을 불러오는 중이거나 불러오지 못했습니다."
        )
    check_inputs(req)
    path = resolve_image(req.image)
    return await asyncio.get_running_loop().run_in_executor(EXECUTOR, run, req, path)
