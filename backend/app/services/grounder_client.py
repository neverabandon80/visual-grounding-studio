"""The only place the app calls the model server."""

import logging
import os

import httpx

from app.errors import ApiError

log = logging.getLogger("app.grounder_client")

GROUNDER_URL = os.environ.get("VG_GROUNDER_URL", "http://grounder:8000")
HEALTH_TIMEOUT_S = 2.0
CONNECT_TIMEOUT_S = 5.0

# Model server errors the caller can act on keep their status; anything else becomes 502.
PASSED_ON = {404: "IMAGE_NOT_FOUND", 422: "INVALID_IMAGE", 503: "MODEL_NOT_READY"}


async def model_state() -> str:
    """Return the model server's state: loading, loaded or unavailable (also when unreachable)."""
    try:
        async with httpx.AsyncClient(timeout=HEALTH_TIMEOUT_S) as client:
            r = await client.get(f"{GROUNDER_URL}/internal/health")
            r.raise_for_status()
            model = r.json().get("model")
    except (httpx.HTTPError, ValueError):
        return "unavailable"
    return model if model in ("loading", "loaded") else "unavailable"


def _not_ready() -> ApiError:
    return ApiError(503, "MODEL_NOT_READY", "모델 서버에 연결하지 못했습니다.")


def _message(r: httpx.Response, default: str) -> str:
    try:
        return r.json()["message"]
    except (ValueError, KeyError, TypeError):
        return default


async def ground(body: dict, timeout_s: float) -> dict:
    """POST /internal/ground; returns the JSON body or raises the public error."""
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(timeout_s, connect=CONNECT_TIMEOUT_S)
        ) as client:
            r = await client.post(f"{GROUNDER_URL}/internal/ground", json=body)
    except httpx.ConnectTimeout as e:
        raise _not_ready() from e
    except httpx.TimeoutException as e:
        raise ApiError(
            504, "TIMEOUT", "요청 제한 시간 안에 처리하지 못했습니다."
        ) from e
    except httpx.TransportError as e:
        raise _not_ready() from e

    default = "모델 서버가 오류를 돌려주었습니다."
    if r.status_code in PASSED_ON:
        raise ApiError(r.status_code, PASSED_ON[r.status_code], _message(r, default))
    if r.status_code == 500:
        raise ApiError(502, "MODEL_ERROR", _message(r, default))
    if (
        r.status_code != 200
    ):  # 400 included: the app checks requests before sending them
        log.error("model server answered %d: %s", r.status_code, r.text[:500])
        raise ApiError(502, "MODEL_ERROR", default)
    try:
        return r.json()
    except ValueError as e:
        raise ApiError(502, "MODEL_ERROR", default) from e
