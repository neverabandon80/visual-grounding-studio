"""Product app (container app): the only host-published port."""

import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException

from app import frontend
from app.api import files, health
from app.api import ground as ground_api
from app.api import images as images_api
from app.errors import ApiError, error_response, invalid_fields
from app.mcp import server as mcp_server
from app.services import images


@asynccontextmanager
async def lifespan(_: FastAPI):
    sweeper = asyncio.create_task(images.sweep_forever())
    async with mcp_server.running():
        yield
    sweeper.cancel()
    with suppress(asyncio.CancelledError):
        await sweeper


app = FastAPI(title="visualgrounding", lifespan=lifespan)
app.add_middleware(images_api.UploadLimit)
app.include_router(health.router)
app.include_router(images_api.router)
app.include_router(ground_api.router)
app.include_router(files.router)
app.router.routes.append(mcp_server.route)


@app.exception_handler(ApiError)
async def on_api_error(_: Request, e: ApiError):
    return error_response(e.status, e.code, e.message)


@app.exception_handler(RequestValidationError)
async def on_invalid_request(_: Request, e: RequestValidationError):
    error = invalid_fields(e.errors())
    return error_response(error.status, error.code, error.message)


@app.exception_handler(HTTPException)
async def on_http_error(request: Request, e: HTTPException):
    if e.status_code == 400:  # a body that cannot be parsed
        return error_response(400, "INVALID_REQUEST", "요청 형식이 올바르지 않습니다.")
    return await http_exception_handler(request, e)


# Last, so /health, /api/v1 and /mcp above are matched first.
if frontend.STATIC_DIR:
    app.mount(
        "/",
        frontend.FrontendFiles(directory=frontend.STATIC_DIR, html=True),
        name="frontend",
    )
