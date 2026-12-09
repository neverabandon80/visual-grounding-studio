"""MCP on the product port: /mcp, Streamable HTTP, stateless, one tool `ground`.

The tool calls services/ground.py like POST /api/v1/ground does, so field rules, the waiting
limit (BUSY), the deadline and error codes are the same; an API error becomes a tool error
`<code>: <message>`.
"""

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi.concurrency import run_in_threadpool
from mcp.server.mcpserver import Image, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field, ValidationError
from starlette.routing import Route

from app.errors import ApiError, invalid_fields
from app.services import ground as ground_service
from app.services import images, render

PATH = "/mcp"
PUBLIC_URL = images.PUBLIC_URL.rstrip("/")
TTL_TEXT = (
    f"{images.TTL_S // 3600}시간"
    if images.TTL_S % 3600 == 0
    else f"{images.TTL_S // 60}분"
)

URL_TEXT = (
    "image_url은 "
    + ", ".join(str(n) for n in images.ALLOWED_NETS)
    + " 대역의 http(s) 이미지만 받는다."
    if images.ALLOWED_NETS
    else "image_url은 이 서버에서 꺼져 있다. 이미지는 위처럼 올려 image_id로 준다."
)

DESCRIPTION = f"""\
이미지에서 대상의 위치(박스·점, 원본 픽셀 좌표)·개수·글자·마스크를 찾거나, 대상만 오려 낸 투명 배경 PNG를 만들 때 쓰는 도구다. 사람·물체 찾기, 개수 세기, 글자 읽기(OCR), 배경 지우기(오려 내기)에 로컬 패키지(rembg, OpenCV 등)를 설치하는 대신 이 도구를 쓴다. 결과를 그린 미리보기 그림(긴 변 {render.MAX_SIDE}px)을 함께 준다. 파일로 내려받을 수 있는 것은 segment·matte의 마스크·오려 낸 이미지뿐이다. 박스 결과 그림 파일이 필요하면 웹 화면의 '결과 PNG 내려받기'를 안내한다.

이미지: image_id와 image_url 중 하나만 준다.
- 로컬 파일은 이 서버가 읽을 수 없다. 먼저 올려 image_id를 받는다:
  curl -F file=@<경로> {PUBLIC_URL}/api/v1/images
  응답의 image_id는 {TTL_TEXT} 동안 쓸 수 있다.
- {URL_TEXT}

작업(task)과 입력:
- refer: query(찾을 대상 한 가지) → 박스
- detect: categories(범주 1–20개) → 범주별 박스
- point: categories 또는 query 중 하나 → 점
- count: query, mode(box 또는 point, 생략하면 box) → 개수와 박스 또는 점
- ocr: query 없으면 모든 글자, 있으면 그 글자를 찾음 → 글자와 박스
- segment: query → 박스와 마스크 파일 링크
- matte: query → 박스, 알파 매트·오려 낸 이미지(투명 배경 PNG) 링크
- similar: reference_boxes(예시 박스 1–5개, [x1, y1, x2, y2] 원본 픽셀) → 비슷한 물체 박스
- caption: 입력 없음 → 이미지를 설명한 한국어 문장과 문장 속 대상 박스

질의는 한국어나 영어로 쓴다. 단 ocr의 찾을 글자는 이미지에 적힌 그대로 쓴다.
좌표는 모두 원본 이미지의 픽셀 기준(왼쪽 위 0,0)이다. 함께 주는 그림은 긴 변 {render.MAX_SIDE}px 이하로 줄인 것이다.
그림의 번호는 결과 items의 순서(1부터)다.
caption은 모델의 영어 문장과 라벨을 한국어로 옮겨 준다. 번역에 실패하면 영어 그대로이고 translation이 failed다.
파일 링크는 {TTL_TEXT} 뒤 사라진다.
요청은 한 번에 하나씩 처리한다. 기다리는 요청이 많으면 BUSY 오류가 난다."""

SUMMARY_FIELDS = (
    "status",
    "task",
    "query",
    "image",
    "found",
    "count",
    "caption",
    "translation",
)

server = MCPServer("visualgrounding")


def _absolute(url: str | None) -> str | None:
    return url and f"{PUBLIC_URL}{url}"


def _file_path(url: str) -> Path:
    return images.result_path(url.rsplit("/", 1)[1])


def summary(result: dict) -> dict:
    """The tool's JSON text: the public result with absolute file links, no prompt_used,
    and raw_output only when the output was not fully understood."""
    out = {name: result[name] for name in SUMMARY_FIELDS if name in result}
    out["items"] = []
    for it in result["items"]:
        item = dict(it)
        if "mask_urls" in it:
            item["mask_urls"] = [_absolute(u) for u in it["mask_urls"]]
        out["items"].append(item)
    if "files" in result:
        out["files"] = {k: _absolute(v) for k, v in result["files"].items()}
    out["elapsed_ms"] = result["elapsed_ms"]
    out["waited_ms"] = result["waited_ms"]
    if result["status"] != "ok":
        out["raw_output"] = result["raw_output"]
    return out


def _picture(result: dict) -> bytes:
    rel = images.image_path(result["image"]["image_id"])
    masks = [
        [u and _file_path(u) for u in it.get("mask_urls", [])] for it in result["items"]
    ]
    return render.render(Path(images.DATA_ROOT) / rel, result["items"], masks)


def _tool_error(e: ApiError) -> ToolError:
    return ToolError(f"{e.code}: {e.message}")


@server.tool(name="ground", description=DESCRIPTION, structured_output=False)
async def ground(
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
    ],
    image_id: Annotated[
        str | None, Field(description="POST /api/v1/images로 받은 이미지 ID")
    ] = None,
    image_url: Annotated[
        str | None,
        Field(
            description="허용한 네트워크의 http(s) 이미지 주소(서버 설정이 없으면 꺼짐)"
        ),
    ] = None,
    query: Annotated[
        str | None, Field(description="찾을 대상(한국어나 영어). ocr은 적힌 그대로")
    ] = None,
    categories: Annotated[
        list[str] | None, Field(description="detect·point의 범주 목록(1–20개)")
    ] = None,
    mode: Annotated[
        Literal["box", "point"] | None,
        Field(description="count에서만. 생략하면 box"),
    ] = None,
    reference_boxes: Annotated[
        list[list[float]] | None,
        Field(description="similar의 예시 박스 [x1, y1, x2, y2](원본 픽셀, 1–5개)"),
    ] = None,
) -> list:
    given = {
        "image_id": image_id,
        "image_url": image_url,
        "query": query,
        "categories": categories,
        "mode": mode,
        "reference_boxes": reference_boxes,
    }
    try:
        req = ground_service.GroundRequest(
            task=task, **{k: v for k, v in given.items() if v is not None}
        )
    except ValidationError as e:
        raise _tool_error(invalid_fields(e.errors())) from e
    try:
        result = await ground_service.ground(req)
        content: list = [json.dumps(summary(result), ensure_ascii=False)]
        if result["found"]:
            content.append(Image(data=await run_in_threadpool(_picture, result)))
    except ApiError as e:
        raise _tool_error(e) from e
    return content


class _Endpoint:
    """ASGI endpoint for /mcp that uses the session manager of the running app."""

    async def __call__(self, scope, receive, send) -> None:
        await server.session_manager.handle_request(scope, receive, send)


route = Route(PATH, endpoint=_Endpoint())


@asynccontextmanager
async def running():
    """Run in the app lifespan. A session manager runs only once, so each start makes a new one.
    host="0.0.0.0" leaves the SDK's Host check off (clients reach the server by IP or any host name)."""
    server.streamable_http_app(
        streamable_http_path=PATH,
        stateless_http=True,
        json_response=True,
        host="0.0.0.0",
    )
    async with server.session_manager.run():
        yield
