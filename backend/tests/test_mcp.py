"""/mcp with the MCP SDK client over the app's ASGI interface and a fake model server."""

import asyncio
import base64
import json
from io import BytesIO

import httpx
import httpx2
import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from PIL import Image

from app.main import app
from app.mcp import server as mcp_server
from app.services import ground, images

BASE = "http://192.0.2.10:8000"  # the Host header a client sends when it uses the server's IP
RES = "res_0123456789ab"
RealAsyncClient = httpx.AsyncClient
OK_BODY = {
    "status": "ok",
    "task": "refer",
    "image": {"width": 200, "height": 100},
    "found": True,
    "items": [{"label": "개", "boxes": [[0, 0, 100, 50]], "points": []}],
    "elapsed_ms": 123,
    "prompt_used": "p",
    "raw_output": "<ref>개</ref>",
}


@pytest.fixture(autouse=True)
def root(tmp_path, monkeypatch):
    (tmp_path / "files").mkdir()
    monkeypatch.setattr(images, "DATA_ROOT", str(tmp_path))
    monkeypatch.setattr(ground, "_in_flight", 0)
    monkeypatch.setattr(ground, "_turn", asyncio.Semaphore(1))
    monkeypatch.setattr(mcp_server, "PUBLIC_URL", BASE)
    return tmp_path


def fake_grounder(monkeypatch, handler):
    def make(**kwargs):
        return RealAsyncClient(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", make)  # the SDK uses httpx2, not httpx


def answer(monkeypatch, body=None, status=200):
    seen = []

    def handler(req):
        seen.append(json.loads(req.content))
        return httpx.Response(status, json=OK_BODY if body is None else body)

    fake_grounder(monkeypatch, handler)
    return seen


def upload(size=(200, 100)):
    buf = BytesIO()
    Image.new("RGB", size).save(buf, "PNG")
    return images.store(buf.getvalue())["image_id"]


async def _with_client(fn):
    async with (
        mcp_server.running(),
        httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=app), base_url=BASE
        ) as http,
        Client(streamable_http_client(f"{BASE}/mcp", http_client=http)) as client,
    ):
        return await fn(client)


def call(**args):
    return asyncio.run(_with_client(lambda c: c.call_tool("ground", args)))


def parts(result):
    assert not result.is_error, result.content[0].text
    text = json.loads(result.content[0].text)
    pictures = [
        Image.open(BytesIO(base64.b64decode(c.data)))
        for c in result.content[1:]
        if c.type == "image"
    ]
    return text, pictures


def error_text(result):
    assert result.is_error
    return result.content[0].text


# ---- tool list


def test_tool_list():
    tools = asyncio.run(_with_client(lambda c: c.list_tools())).tools
    assert [t.name for t in tools] == ["ground"]
    schema = tools[0].input_schema
    assert set(schema["properties"]) == {
        "task",
        "image_id",
        "image_url",
        "query",
        "categories",
        "mode",
        "reference_boxes",
    }
    assert schema["required"] == ["task"]
    text = tools[0].description
    assert f"curl -F file=@<경로> {images.PUBLIC_URL.rstrip('/')}/api/v1/images" in text
    assert (
        "image_url은 이 서버에서 꺼져 있다" in text
        and "ocr의 찾을 글자는 이미지에 적힌 그대로" in text
    )
    assert "translation이 failed" in text and "1시간" in text
    # Claude Code picks the tool without its name only when it says what it is for.
    assert text.startswith(
        "이미지에서 대상의 위치(박스·점, 원본 픽셀 좌표)·개수·글자·마스크를 찾거나"
    )
    assert "로컬 패키지(rembg, OpenCV 등)를 설치하는 대신 이 도구를 쓴다" in text
    # Box results have no PNG file link, so Claude Code should not redraw them locally.
    assert "결과를 그린 미리보기 그림(긴 변 1280px)을 함께 준다" in text
    assert (
        "박스 결과 그림 파일이 필요하면 웹 화면의 '결과 PNG 내려받기'를 안내한다"
        in text
    )


# ---- results


def test_refer_text_and_picture(monkeypatch):
    seen = answer(monkeypatch)
    image_id = upload()
    text, pictures = parts(call(task="refer", image_id=image_id, query="개"))
    assert text == {
        "status": "ok",
        "task": "refer",
        "query": "개",
        "image": {"image_id": image_id, "width": 200, "height": 100},
        "found": True,
        "items": OK_BODY["items"],
        "elapsed_ms": 123,
        "waited_ms": text["waited_ms"],
    }
    assert len(pictures) == 1 and pictures[0].size == (200, 100)
    assert seen[0]["task"] == "refer" and seen[0]["query"] == "개"


def test_matte_links_are_absolute(monkeypatch, root):
    folder = root / "files" / RES
    folder.mkdir()
    Image.new("L", (200, 100), 255).save(folder / "mask_000.png")
    answer(
        monkeypatch,
        {
            **OK_BODY,
            "task": "matte",
            "items": [
                {
                    "label": "사람",
                    "boxes": [[0, 0, 50, 50], [60, 0, 90, 50]],
                    "points": [],
                    "mask_files": [f"files/{RES}/mask_000.png", None],
                }
            ],
            "files": {
                "alpha": f"files/{RES}/alpha.png",
                "cutout": f"files/{RES}/cutout.png",
            },
        },
    )
    text, pictures = parts(call(task="matte", image_id=upload(), query="사람"))
    assert text["files"] == {
        "alpha_url": f"{BASE}/api/v1/files/{RES}_alpha.png",
        "cutout_url": f"{BASE}/api/v1/files/{RES}_cutout.png",
    }
    assert text["items"][0]["mask_urls"] == [
        f"{BASE}/api/v1/files/{RES}_mask_000.png",
        None,
    ]
    assert len(pictures) == 1


def test_caption_translation_passed_on(monkeypatch):
    answer(
        monkeypatch,
        {**OK_BODY, "task": "caption", "caption": "A dog.", "translation": "failed"},
    )
    text, _ = parts(call(task="caption", image_id=upload()))
    assert text["caption"] == "A dog." and text["translation"] == "failed"
    assert "query" not in text


def test_not_found_sends_no_picture(monkeypatch):
    answer(monkeypatch, {**OK_BODY, "found": False, "items": []})
    text, pictures = parts(call(task="refer", image_id=upload(), query="고양이"))
    assert text["found"] is False and pictures == [] and "raw_output" not in text


def test_invalid_output_keeps_raw_output(monkeypatch):
    raw = {**OK_BODY, "status": "invalid_output", "found": False, "items": []}
    answer(monkeypatch, {**raw, "raw_output": "I see a dog."})
    text, pictures = parts(call(task="refer", image_id=upload(), query="개"))
    assert text["raw_output"] == "I see a dog." and pictures == []


def test_truncated_draws_kept_items(monkeypatch):
    answer(monkeypatch, {**OK_BODY, "status": "truncated"})
    text, pictures = parts(call(task="refer", image_id=upload(), query="개"))
    assert text["status"] == "truncated" and "raw_output" in text
    assert len(pictures) == 1


def test_unknown_argument_is_ignored(monkeypatch):
    """SDK default: arguments the tool does not declare are dropped (the public API refuses them)."""
    seen = answer(monkeypatch)
    parts(call(task="segment", image_id=upload(), query="파라솔", mask_threshold=0.7))
    assert "mask_threshold" not in seen[0]


# ---- errors: the public API's codes as tool errors


def test_field_rules(monkeypatch):
    answer(monkeypatch)
    image_id = upload()
    assert error_text(call(task="refer", image_id=image_id)).endswith(
        "INVALID_REQUEST: refer에는 query가 필요합니다."
    )
    assert "INVALID_REQUEST" in error_text(
        call(task="detect", image_id=image_id, categories=["a"] * 21)
    )
    assert "INVALID_REQUEST" in error_text(
        call(task="ocr", image_id=image_id, categories=["a"])
    )
    assert "INVALID_REQUEST" in error_text(call(task="caption"))


def test_unknown_image():
    assert "IMAGE_NOT_FOUND" in error_text(
        call(task="caption", image_id="img_000000000000")
    )


def test_model_errors(monkeypatch):
    image_id = upload()
    answer(monkeypatch, {"code": "MODEL_ERROR", "message": "CUDA out of memory"}, 500)
    assert error_text(call(task="caption", image_id=image_id)).endswith(
        "MODEL_ERROR: CUDA out of memory"
    )

    def refuse(req):
        raise httpx.ConnectError("refused", request=req)

    fake_grounder(monkeypatch, refuse)
    assert "MODEL_NOT_READY" in error_text(call(task="caption", image_id=image_id))

    def slow(req):
        raise httpx.ReadTimeout("slow", request=req)

    fake_grounder(monkeypatch, slow)
    assert "TIMEOUT" in error_text(call(task="caption", image_id=image_id))


def test_busy(monkeypatch):
    answer(monkeypatch)
    monkeypatch.setattr(ground, "_in_flight", ground.MAX_WAITING + 1)
    assert "BUSY" in error_text(call(task="caption", image_id=upload()))
