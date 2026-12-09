"""WeVisOne-VL engine wrapper: load, task mapping, one call.

The model package is imported inside `load_engine` only: test machines and the app image do not have it.
Prompts come from `wevisone_vl.prompts.build_prompt`, which `engine.predict` calls itself; only
`caption` passes a prompt (freeform has no instruction of its own).
"""

import gc
import sys
import time
from dataclasses import dataclass, field
from typing import Any

ENGINE_TASK = {
    "refer": "referring",
    "detect": "detection",
    "point": "point",
    "segment": "segmentation",
    "matte": "matting",
}
CAPTION_PROMPT = "describe the image with bounding boxes in detail"  # demo value


def engine_args(
    task: str, query=None, categories=None, mode=None, reference_boxes=None
) -> dict[str, Any]:
    """API task -> engine.predict arguments."""
    if task == "count":
        return {
            "task": "count_point" if mode == "point" else "count_box",
            "query": query,
        }
    if task == "ocr":
        return (
            {"task": "ocr_grounding", "query": query}
            if query
            else {"task": "ocr", "query": ""}
        )
    if task == "caption":
        return {"task": "freeform", "query": "", "prompt": CAPTION_PROMPT}
    if task == "similar":
        return {
            "task": "visual_prompt",
            "query": "",
            "reference_boxes": reference_boxes,
        }
    if task in ("detect", "point") and categories:
        return {"task": ENGINE_TASK[task], "query": list(categories)}
    return {"task": ENGINE_TASK[task], "query": query}


@dataclass
class Raw:
    response: str
    prompt: str
    masks: list = field(default_factory=list)
    output_tokens: int = 0
    elapsed_ms: int = 0
    gpu_peak_mib: int | None = None


def load_engine(model_dir: str, decoder_batch_size: int):
    from wevisone_vl import WeVisOneVL

    # compose exposes one GPU (VG_GPU), which is cuda:0 inside the container.
    return WeVisOneVL(
        model_dir,
        backend="transformers",
        device="cuda:0",
        dtype="bfloat16",
        decoder_batch_size=decoder_batch_size,
    )


def _torch():
    """torch if the engine has loaded it (never imported here: tests run without torch)."""
    return sys.modules.get("torch")


def predict(engine, image, args: dict[str, Any], max_new_tokens: int) -> Raw:
    """One engine call. Masks are decoded only for segment and matte."""
    torch = _torch()
    if torch is not None and torch.cuda.is_available():
        torch.cuda.reset_peak_memory_stats()
    started = time.perf_counter()
    r = engine.predict(
        image,
        max_new_tokens=max_new_tokens,
        temperature=0.0,
        decode_matting=args["task"] in ("segmentation", "matting"),
        **args,
    )
    elapsed_ms = int((time.perf_counter() - started) * 1000)
    peak = None
    if torch is not None and torch.cuda.is_available():
        peak = int(torch.cuda.max_memory_allocated() / 2**20)
    n_tokens = len(engine.tokenizer(r.response, add_special_tokens=False)["input_ids"])
    return Raw(r.response, r.prompt, list(r.masks), n_tokens, elapsed_ms, peak)


def is_oom(e: BaseException) -> bool:
    return type(e).__name__ == "OutOfMemoryError" or "CUDA out of memory" in str(e)


def free_gpu() -> None:
    """After a failed call: drop references and return cached blocks so the next request has room."""
    gc.collect()
    torch = _torch()
    if torch is not None and torch.cuda.is_available():
        torch.cuda.empty_cache()
