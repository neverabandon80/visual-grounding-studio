"""GET /api/v1/files/{file_id}: result PNGs (docs/openapi.yaml). No no-cache: ids never change content."""

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.services import images

router = APIRouter()


# `:path` so that an id with slashes also gets the API's 404 body.
@router.get("/api/v1/files/{file_id:path}")
async def get_file(file_id: str) -> FileResponse:
    return FileResponse(images.result_path(file_id), media_type="image/png")
