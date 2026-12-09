"""POST /api/v1/ground (docs/openapi.yaml)."""

from fastapi import APIRouter, Response

from app.services import ground as ground_service

router = APIRouter()


@router.post("/api/v1/ground")
async def ground(req: ground_service.GroundRequest, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-cache"
    return await ground_service.ground(req)
