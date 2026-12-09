"""GET /health at the root (openapi getHealth). A load balancer or reverse proxy can poll it."""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.services import ground, grounder_client

router = APIRouter()


@router.get("/health")
async def health() -> JSONResponse:
    model = await grounder_client.model_state()
    ok = model == "loaded"
    return JSONResponse(
        {
            "status": "ok" if ok else "degraded",
            "model": model,
            "queue_length": ground.queue_length(),
        },
        status_code=200 if ok else 503,
        headers={"Cache-Control": "no-cache"},
    )
