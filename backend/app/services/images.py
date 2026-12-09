"""Image input: checks, EXIF rotation, storage under files/, image_url download, TTL.

/ground takes `image_path` and `fetch_url`. There is no GET /images/{id}.
"""

import asyncio
import ipaddress
import logging
import os
import re
import secrets
import shutil
import socket
import threading
import time
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps

from app.errors import ApiError

log = logging.getLogger("app.images")

DATA_ROOT = "/data/visualgrounding"
MAX_BYTES = int(os.environ.get("VG_MAX_IMAGE_BYTES", "52428800"))
MAX_PIXELS = int(os.environ.get("VG_MAX_IMAGE_PIXELS", "178956970"))
TTL_S = int(os.environ.get("VG_FILE_TTL", "3600"))
URL_TIMEOUT_S = float(os.environ.get("VG_IMAGE_URL_TIMEOUT", "30"))
URL_CONNECT_TIMEOUT_S = 5.0
ALLOWED_NETS = [
    ipaddress.ip_network(n.strip())
    for n in os.environ.get("VG_IMAGE_URL_ALLOWED_NETS", "").split(",")
    if n.strip()
]
PUBLIC_URL = os.environ.get("VISUALGROUNDING_PUBLIC_URL", "")
SWEEP_INTERVAL_S = 60

EXTENSION = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}
SAVE_OPTIONS = {"JPEG": {"quality": 95}, "PNG": {}, "WEBP": {"quality": 95}}
ORIENTATION_TAG = 0x0112
ID_RE = re.compile(r"img_[0-9a-f]{12}")
RESULT_PATH_RE = re.compile(r"files/(res_[0-9a-f]{12})/(alpha|cutout|mask_\d{3,})\.png")
RESULT_ID_RE = re.compile(r"(res_[0-9a-f]{12})_(alpha|cutout|mask_\d{3,})\.png")

# A full-size image is about 512MiB of RGB; a few uploads at once must not take the app down.
_decode_slots = threading.BoundedSemaphore(2)
_transport: httpx.AsyncBaseTransport | None = None  # tests replace the network


def _too_large(message: str) -> ApiError:
    return ApiError(413, "IMAGE_TOO_LARGE", message)


def _invalid() -> ApiError:
    return ApiError(422, "INVALID_IMAGE", "이미지를 열 수 없습니다.")


def sniff(data: bytes) -> str | None:
    """The format from the file's first bytes (the name and declared type are not used)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def _decode(data: bytes, fmt: str) -> tuple[bytes, int, int]:
    """Header checks, then a full decode. Returns the bytes to store and the upright size."""
    too_many = f"이미지가 너무 큽니다(화소 상한 {MAX_PIXELS:,})."
    try:
        im = Image.open(BytesIO(data), formats=[fmt])
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as e:
        raise _too_large(too_many) from e
    except Exception as e:
        raise _invalid() from e
    if im.width * im.height > MAX_PIXELS:
        raise _too_large(too_many)
    try:
        im.load()
        if im.getexif().get(ORIENTATION_TAG, 1) not in range(2, 9):
            return data, im.width, im.height  # stored as received
        upright = ImageOps.exif_transpose(im)
        out = BytesIO()
        # No exif= here: the stored file has no orientation left for the grounder to apply.
        upright.save(out, fmt, **SAVE_OPTIONS[fmt])
    except Exception as e:
        raise _invalid() from e
    return out.getvalue(), upright.width, upright.height


def _expires_at(mtime: float) -> str:
    return (
        datetime.fromtimestamp(mtime + TTL_S, UTC)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def store(data: bytes) -> dict:
    """Check, rotate and save an image; returns openapi `ImageInfo`. Blocking: run in a thread."""
    if len(data) > MAX_BYTES:
        raise _too_large(f"이미지가 너무 큽니다(상한 {MAX_BYTES:,}바이트).")
    fmt = sniff(data)
    if fmt is None:
        raise ApiError(
            415, "UNSUPPORTED_MEDIA", "JPEG, PNG, WebP 이미지만 받을 수 있습니다."
        )
    with _decode_slots:
        payload, width, height = _decode(data, fmt)

    files = Path(DATA_ROOT) / "files"
    files.mkdir(parents=True, exist_ok=True)
    image_id = f"img_{secrets.token_hex(6)}"
    path = files / f"{image_id}.{EXTENSION[fmt]}"
    tmp = files / f".tmp_{image_id}"
    try:
        tmp.write_bytes(payload)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return {
        "image_id": image_id,
        "width": width,
        "height": height,
        "expires_at": _expires_at(path.stat().st_mtime),
    }


def image_path(image_id: str) -> str:
    """The stored image's path relative to the data root; 404 if unknown or expired."""
    if ID_RE.fullmatch(image_id):
        for path in (Path(DATA_ROOT) / "files").glob(f"{image_id}.*"):
            try:
                if time.time() < path.stat().st_mtime + TTL_S:
                    return f"files/{path.name}"
            except FileNotFoundError:
                pass
    raise ApiError(
        404, "IMAGE_NOT_FOUND", "이미지를 찾을 수 없습니다. 다시 올려 주세요."
    )


# ---- result files


def file_url(rel: str) -> str:
    """The model server's `files/res_x/alpha.png` -> `/api/v1/files/res_x_alpha.png`."""
    m = RESULT_PATH_RE.fullmatch(rel)
    if m is None:
        raise ValueError(f"not a result file: {rel}")
    return f"/api/v1/files/{m[1]}_{m[2]}.png"


def result_path(file_id: str) -> Path:
    """The path of a result file; 404 unless the id is well formed, in files/ and not expired."""
    m = RESULT_ID_RE.fullmatch(file_id)
    if m:
        files = os.path.realpath(Path(DATA_ROOT) / "files")
        folder = Path(DATA_ROOT) / "files" / m[1]
        path = folder / f"{m[2]}.png"
        try:
            fresh = time.time() < folder.stat().st_mtime + TTL_S
        except FileNotFoundError:
            fresh = False
        if (
            fresh
            and path.is_file()
            and Path(os.path.realpath(path)).is_relative_to(files)
        ):
            return path
    raise ApiError(404, "IMAGE_NOT_FOUND", "파일을 찾을 수 없습니다.")


# ---- image_url


def _url_failed(message: str) -> ApiError:
    return ApiError(422, "IMAGE_URL_FAILED", message)


async def _resolve(host: str, port: int) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(
        host, port, type=socket.SOCK_STREAM
    )
    return [info[4][0] for info in infos]


def _allowed(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if addr.is_loopback or addr.is_link_local or ip == urlsplit(PUBLIC_URL).hostname:
        return False
    return any(addr in net for net in ALLOWED_NETS)


async def _pinned_address(url: httpx.URL) -> str:
    """One address to connect to. Every address the name resolves to must be allowed."""
    try:
        ips = await _resolve(
            url.host, url.port or (443 if url.scheme == "https" else 80)
        )
    except OSError as e:
        raise _url_failed("이미지 주소의 호스트를 찾을 수 없습니다.") from e
    if not ips or not all(_allowed(ip) for ip in ips):
        raise _url_failed(
            "이 주소의 이미지는 받을 수 없습니다(허용한 네트워크의 주소만 받음)."
        )
    return ips[0]


async def _download(url_text: str) -> bytes:
    if not ALLOWED_NETS:
        raise _url_failed(
            "이 서버는 이미지 주소 입력을 받지 않습니다(관리자가 켜야 합니다)."
        )
    try:
        url = httpx.URL(url_text)
    except httpx.InvalidURL as e:
        raise _url_failed("이미지 주소가 올바르지 않습니다.") from e
    if url.scheme not in ("http", "https") or not url.host:
        raise _url_failed("이미지 주소는 http(s)만 받을 수 있습니다.")
    too_big = f"이미지 주소의 파일이 너무 큽니다(상한 {MAX_BYTES:,}바이트)."
    try:
        async with asyncio.timeout(URL_TIMEOUT_S):
            ip = await _pinned_address(url)
            # Connect to the checked address; the name stays in Host and in the TLS check.
            async with (
                httpx.AsyncClient(
                    timeout=httpx.Timeout(URL_TIMEOUT_S, connect=URL_CONNECT_TIMEOUT_S),
                    follow_redirects=False,
                    trust_env=False,
                    transport=_transport,
                ) as client,
                client.stream(
                    "GET",
                    url.copy_with(host=ip),
                    headers={"Host": url.netloc.decode("ascii")},
                    extensions={"sni_hostname": url.raw_host.decode("ascii")},
                ) as r,
            ):
                if r.status_code != 200:
                    raise _url_failed(
                        f"이미지 주소가 오류를 돌려주었습니다(HTTP {r.status_code})."
                    )
                declared = r.headers.get("content-length", "")
                if declared.isdigit() and int(declared) > MAX_BYTES:
                    raise _url_failed(too_big)
                chunks, total = [], 0
                async for chunk in r.aiter_bytes():
                    total += len(chunk)
                    if total > MAX_BYTES:
                        raise _url_failed(too_big)
                    chunks.append(chunk)
    except TimeoutError as e:
        raise _url_failed("이미지 주소에서 제한 시간 안에 받지 못했습니다.") from e
    except httpx.HTTPError as e:
        raise _url_failed("이미지 주소에서 받지 못했습니다.") from e
    return b"".join(chunks)


async def fetch_url(url: str) -> dict:
    """Download an image_url and store it like an upload."""
    data = await _download(url)
    return await asyncio.to_thread(store, data)


# ---- TTL


def sweep(now: float | None = None) -> int:
    """Delete entries directly under files/ older than the TTL (never anything else)."""
    files = Path(DATA_ROOT) / "files"
    if not files.is_dir():
        return 0
    now = time.time() if now is None else now
    removed = 0
    with os.scandir(files) as entries:
        for entry in entries:
            try:
                if now < entry.stat(follow_symlinks=False).st_mtime + TTL_S:
                    continue
                if entry.is_dir(follow_symlinks=False):
                    shutil.rmtree(entry.path)
                else:
                    os.unlink(entry.path)  # a symlink: the link only
                removed += 1
            except OSError:
                log.warning("sweep could not remove %s", entry.path, exc_info=True)
    return removed


async def sweep_forever() -> None:
    while True:
        try:
            await asyncio.to_thread(sweep)
        except Exception:
            log.exception("sweep failed")
        await asyncio.sleep(SWEEP_INTERVAL_S)
