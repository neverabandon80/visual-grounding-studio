"""POST /api/v1/images (docs/openapi.yaml)."""

from fastapi import APIRouter, Response, UploadFile
from fastapi.concurrency import run_in_threadpool

from app.errors import error_response
from app.services import images

UPLOAD_PATH = "/api/v1/images"
MULTIPART_OVERHEAD = 1024 * 1024  # the exact file size is checked in images.store

router = APIRouter()


@router.post(UPLOAD_PATH, status_code=201)
async def upload_image(file: UploadFile, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-cache"
    return await run_in_threadpool(images.store, await file.read())


class _BodyTooLarge(Exception):
    pass


class UploadLimit:
    """Stops an upload body over the limit: FastAPI reads the whole form before the handler."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or scope["path"] != UPLOAD_PATH
            or scope["method"] != "POST"
        ):
            await self.app(scope, receive, send)
            return
        limit = images.MAX_BYTES + MULTIPART_OVERHEAD
        too_large = error_response(
            413,
            "IMAGE_TOO_LARGE",
            f"이미지가 너무 큽니다(상한 {images.MAX_BYTES:,}바이트).",
        )
        declared = dict(scope["headers"]).get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            await too_large(scope, receive, send)
            return

        seen, exceeded = 0, False

        async def counted_receive():
            nonlocal seen, exceeded
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:
                    exceeded = True
                    raise _BodyTooLarge
            return message

        async def guarded_send(message):
            if not exceeded:  # FastAPI turns the stopped read into its own 400
                await send(message)

        try:
            await self.app(scope, counted_receive, guarded_send)
        except _BodyTooLarge:
            pass
        if exceeded:
            await too_large(scope, receive, send)
