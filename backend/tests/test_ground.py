"""POST /api/v1/ground and GET /api/v1/files with a fake model server (no model needed)."""

import asyncio
import os
from io import BytesIO

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.services import ground, images

client = TestClient(app)
RealAsyncClient = httpx.AsyncClient

RES = "res_0123456789ab"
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
    return tmp_path


def fake_grounder(monkeypatch, handler):
    def make(**kwargs):
        return RealAsyncClient(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", make)


def answer(monkeypatch, body=None, status=200):
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(status, json=OK_BODY if body is None else body)

    fake_grounder(monkeypatch, handler)
    return seen


def upload():
    buf = BytesIO()
    Image.new("RGB", (200, 100)).save(buf, "JPEG")
    return images.store(buf.getvalue())["image_id"]


def post(**body):
    return client.post("/api/v1/ground", json=body)


# ---- request and response form


def test_refer_ok(monkeypatch):
    seen = answer(monkeypatch, {**OK_BODY, "future_field": 1})
    image_id = upload()
    r = post(image_id=image_id, task="refer", query="개")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
    assert r.json() == {
        "status": "ok",
        "task": "refer",
        "image": {"image_id": image_id, "width": 200, "height": 100},
        "found": True,
        "items": OK_BODY["items"],
        "query": "개",
        "elapsed_ms": 123,
        "waited_ms": r.json()["waited_ms"],
        "prompt_used": "p",
        "raw_output": "<ref>개</ref>",
    }
    sent = httpx.Response(200, content=seen[0].content).json()
    assert sent["task"] == "refer" and sent["query"] == "개"
    assert sent["image"].startswith(f"files/{image_id}.")


def test_categories_joined_and_count_kept(monkeypatch):
    answer(monkeypatch, {**OK_BODY, "task": "detect", "count": 3})
    j = post(image_id=upload(), task="detect", categories=["소파", "램프"]).json()
    assert j["query"] == "소파, 램프" and j["count"] == 3


def test_caption_has_no_query(monkeypatch):
    answer(monkeypatch, {**OK_BODY, "task": "caption", "caption": "문장"})
    j = post(image_id=upload(), task="caption").json()
    assert j["caption"] == "문장" and "query" not in j


def test_translation_is_passed_on(monkeypatch):
    raw = {**OK_BODY, "task": "caption", "caption": "문장", "translation": "failed"}
    answer(monkeypatch, raw)
    assert post(image_id=upload(), task="caption").json()["translation"] == "failed"


def test_file_paths_become_urls(monkeypatch):
    raw = {
        **OK_BODY,
        "task": "matte",
        "items": [
            {
                "label": "사람",
                "boxes": [[0, 0, 5, 5], [1, 1, 6, 6]],
                "points": [],
                "mask_files": [f"files/{RES}/mask_000.png", None],
            }
        ],
        "files": {
            "alpha": f"files/{RES}/alpha.png",
            "cutout": f"files/{RES}/cutout.png",
        },
    }
    answer(monkeypatch, raw)
    j = post(image_id=upload(), task="matte", query="사람").json()
    assert j["files"] == {
        "alpha_url": f"/api/v1/files/{RES}_alpha.png",
        "cutout_url": f"/api/v1/files/{RES}_cutout.png",
    }
    assert j["items"][0]["mask_urls"] == [f"/api/v1/files/{RES}_mask_000.png", None]
    assert "mask_files" not in j["items"][0]


def test_mask_threshold_is_sent(monkeypatch):
    seen = answer(monkeypatch)
    post(image_id=upload(), task="segment", query="파라솔", mask_threshold=0.7)
    assert b'"mask_threshold":0.7' in seen[0].content


def test_image_url(monkeypatch):
    seen = answer(monkeypatch)
    image_id = upload()

    async def fetched(url):
        assert url == "http://10.1.2.3/a.jpg"
        return {"image_id": image_id}

    monkeypatch.setattr(images, "fetch_url", fetched)
    r = post(image_url="http://10.1.2.3/a.jpg", task="refer", query="개")
    assert r.status_code == 200 and r.json()["image"]["image_id"] == image_id
    assert len(seen) == 1


# ---- field rules


@pytest.mark.parametrize(
    "body",
    [
        {"task": "refer", "query": "개"},
        {"task": "detect", "categories": ["개"]},
        {"task": "point", "categories": ["개"]},
        {"task": "point", "query": "개"},
        {"task": "count", "query": "개", "mode": "point"},
        {"task": "count", "query": "개"},
        {"task": "ocr"},
        {"task": "ocr", "query": "COFFEE"},
        {"task": "segment", "query": "개", "mask_threshold": 0.05},
        {"task": "matte", "query": "개"},
        {"task": "similar", "reference_boxes": [[0, 0, 200, 100]]},
        {"task": "caption"},
    ],
)
def test_valid_combinations(monkeypatch, body):
    answer(monkeypatch)
    assert post(image_id=upload(), **body).status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"task": "refer"},
        {"task": "detect"},
        {"task": "point"},
        {"task": "count"},
        {"task": "segment"},
        {"task": "matte"},
        {"task": "similar"},
        {"task": "detect", "categories": ["개"], "query": "개"},
        {"task": "point", "categories": ["개"], "query": "개"},
        {"task": "refer", "query": "개", "mode": "box"},
        {"task": "refer", "query": "개", "categories": ["개"]},
        {"task": "matte", "query": "개", "mask_threshold": 0.5},
        {"task": "caption", "query": "개"},
        {"task": "ocr", "reference_boxes": [[0, 0, 1, 1]]},
        {"task": "refer", "query": "   "},
        {"task": "refer", "query": ""},
        {"task": "refer", "query": "가" * 301},
        {"task": "detect", "categories": []},
        {"task": "detect", "categories": ["개", " "]},
        {"task": "detect", "categories": ["개"] * 21},
        {"task": "similar", "reference_boxes": []},
        {"task": "similar", "reference_boxes": [[0, 0, 1, 1]] * 6},
        {"task": "similar", "reference_boxes": [[0, 0, 1]]},
        {"task": "similar", "reference_boxes": [[5, 0, 5, 1]]},
        {"task": "similar", "reference_boxes": [[-1, 0, 5, 1]]},
        {"task": "similar", "reference_boxes": [[0, 0, 201, 100]]},
        {"task": "segment", "query": "개", "mask_threshold": 0.96},
    ],
)
def test_invalid_combinations(monkeypatch, body):
    seen = answer(monkeypatch)
    r = post(image_id=upload(), **body)
    assert r.status_code == 400 and r.json()["code"] == "INVALID_REQUEST"
    assert r.headers["cache-control"] == "no-cache"
    assert seen == []


def test_infinite_box_refused(monkeypatch):
    seen = answer(monkeypatch)
    r = client.post(
        "/api/v1/ground",
        content=f'{{"image_id":"{upload()}","task":"similar","reference_boxes":[[0,0,Infinity,1]]}}',
        headers={"Content-Type": "application/json"},
    )
    assert r.status_code == 400 and seen == []


def test_image_id_and_url_exactly_one(monkeypatch):
    answer(monkeypatch)
    for extra in (
        {},
        {"image_id": "img_000000000000", "image_url": "http://10.0.0.1/a"},
    ):
        r = post(task="caption", **extra)
        assert r.status_code == 400 and r.json()["code"] == "INVALID_REQUEST"


@pytest.mark.parametrize(
    "body",
    [
        {"task": "nope"},
        {"task": "count", "query": "개", "mode": "circle"},
        {"task": "refer", "query": "개", "max_new_tokens": 5},
    ],
)
def test_outside_the_spec_is_unsupported(monkeypatch, body):
    answer(monkeypatch)
    r = post(image_id=upload(), **body)
    assert r.status_code == 400 and r.json()["code"] == "UNSUPPORTED_OPTION"


def test_bad_json_is_invalid():
    r = client.post(
        "/api/v1/ground", content="{", headers={"Content-Type": "application/json"}
    )
    assert r.status_code == 400 and r.json()["code"] == "INVALID_REQUEST"


# ---- image lookup


def test_expired_image_id(root, monkeypatch):
    seen = answer(monkeypatch)
    image_id = upload()
    path = next((root / "files").glob(f"{image_id}.*"))
    old = path.stat().st_mtime - images.TTL_S - 1
    os.utime(path, (old, old))
    r = post(image_id=image_id, task="caption")
    assert r.status_code == 404 and r.json()["code"] == "IMAGE_NOT_FOUND"
    assert r.headers["cache-control"] == "no-cache"
    assert seen == []


def test_unknown_image_id(monkeypatch):
    answer(monkeypatch)
    assert post(image_id="img_000000000000", task="caption").status_code == 404


# ---- model server errors


@pytest.mark.parametrize(
    ("grounder_status", "status", "code"),
    [
        (400, 502, "MODEL_ERROR"),
        (404, 404, "IMAGE_NOT_FOUND"),
        (422, 422, "INVALID_IMAGE"),
        (500, 502, "MODEL_ERROR"),
        (503, 503, "MODEL_NOT_READY"),
        (418, 502, "MODEL_ERROR"),
    ],
)
def test_grounder_status_mapping(monkeypatch, grounder_status, status, code):
    answer(monkeypatch, {"code": "X", "message": "자세한 설명"}, grounder_status)
    r = post(image_id=upload(), task="caption")
    assert r.status_code == status and r.json()["code"] == code
    assert r.headers["cache-control"] == "no-cache"


def test_oom_message_is_kept(monkeypatch):
    answer(monkeypatch, {"code": "MODEL_ERROR", "message": "CUDA out of memory"}, 500)
    assert "CUDA" in post(image_id=upload(), task="caption").json()["message"]


@pytest.mark.parametrize(
    "raw",
    [
        {"status": "ok"},
        [],
        {**OK_BODY, "files": {"alpha": "../../etc/passwd", "cutout": "x"}},
    ],
)
def test_bad_grounder_body(monkeypatch, raw):
    answer(monkeypatch, raw)
    r = post(image_id=upload(), task="caption")
    assert r.status_code == 502 and r.json()["code"] == "MODEL_ERROR"


def test_grounder_not_json(monkeypatch):
    fake_grounder(monkeypatch, lambda req: httpx.Response(200, content=b"<html>"))
    assert post(image_id=upload(), task="caption").status_code == 502


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (httpx.ConnectError, 503, "MODEL_NOT_READY"),
        (httpx.ConnectTimeout, 503, "MODEL_NOT_READY"),
        (httpx.RemoteProtocolError, 503, "MODEL_NOT_READY"),
        (httpx.ReadTimeout, 504, "TIMEOUT"),
    ],
)
def test_transport_errors(monkeypatch, error, status, code):
    def handler(req):
        raise error("x", request=req)

    fake_grounder(monkeypatch, handler)
    r = post(image_id=upload(), task="caption")
    assert r.status_code == status and r.json()["code"] == code


def test_down_then_up(monkeypatch):
    image_id = upload()

    def refuse(req):
        raise httpx.ConnectError("refused", request=req)

    fake_grounder(monkeypatch, refuse)
    assert post(image_id=image_id, task="caption").status_code == 503
    answer(monkeypatch)
    assert post(image_id=image_id, task="caption").status_code == 200
    assert ground.queue_length() == 0


# ---- waiting limit and deadline


def blocking_grounder(monkeypatch):
    """A model server that answers only after `release` is set; returns (release, calls)."""
    release, calls = asyncio.Event(), []

    async def handler(req):
        if req.url.path.endswith("/health"):
            return httpx.Response(200, json={"model": "loaded"})
        calls.append(req)
        await release.wait()
        return httpx.Response(200, json=OK_BODY)

    fake_grounder(monkeypatch, handler)
    return release, calls


def api():
    return RealAsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=10
    )


async def until(condition):
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0.005)


def test_over_the_limit_is_busy(monkeypatch):
    monkeypatch.setattr(ground, "MAX_WAITING", 1)
    image_id = upload()

    async def scenario():
        release, calls = blocking_grounder(monkeypatch)
        body = {"image_id": image_id, "task": "caption"}
        async with api() as c:
            first = asyncio.create_task(c.post("/api/v1/ground", json=body))
            await until(lambda: len(calls) == 1)
            second = asyncio.create_task(c.post("/api/v1/ground", json=body))
            await until(lambda: ground.queue_length() == 2)

            third = await c.post("/api/v1/ground", json=body)
            assert third.status_code == 429 and third.json()["code"] == "BUSY"
            assert third.headers["cache-control"] == "no-cache"
            assert (await c.get("/health")).json()["queue_length"] == 2
            assert len(calls) == 1  # one at a time

            await asyncio.sleep(0.02)
            release.set()
            a, b = await asyncio.gather(first, second)
        assert a.status_code == b.status_code == 200
        assert b.json()["waited_ms"] > a.json()["waited_ms"]
        assert len(calls) == 2 and ground.queue_length() == 0

    asyncio.run(scenario())


def test_invalid_request_takes_no_slot(monkeypatch):
    monkeypatch.setattr(ground, "MAX_WAITING", 0)
    monkeypatch.setattr(ground, "_in_flight", 1)
    assert post(image_id="img_000000000000", task="refer").status_code == 400


def test_timeout_keeps_the_turn_until_the_model_answers(monkeypatch):
    monkeypatch.setattr(ground, "REQUEST_TIMEOUT_S", 0.05)
    image_id = upload()

    async def scenario():
        release, calls = blocking_grounder(monkeypatch)
        body = {"image_id": image_id, "task": "caption"}
        async with api() as c:
            r = await c.post("/api/v1/ground", json=body)
            assert r.status_code == 504 and r.json()["code"] == "TIMEOUT"
            assert ground.queue_length() == 1

            # Still behind the abandoned call: times out waiting, never reaches the model.
            r = await c.post("/api/v1/ground", json=body)
            assert r.status_code == 504 and len(calls) == 1
            assert ground.queue_length() == 1

            release.set()
            await until(lambda: ground.queue_length() == 0)

    asyncio.run(scenario())


def test_failed_lookup_releases_the_slot(monkeypatch):
    answer(monkeypatch)
    post(image_id="img_000000000000", task="caption")
    assert ground.queue_length() == 0


# ---- result files


@pytest.fixture
def result(root):
    folder = root / "files" / RES
    folder.mkdir()
    for name in ("alpha", "cutout", "mask_000"):
        Image.new("L", (5, 5)).save(folder / f"{name}.png")
    return folder


@pytest.mark.parametrize("name", ["alpha", "cutout", "mask_000"])
def test_file_download(result, name):
    r = client.get(f"/api/v1/files/{RES}_{name}.png")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert "cache-control" not in r.headers
    assert r.content.startswith(b"\x89PNG")


@pytest.mark.parametrize(
    "file_id",
    [
        "nope",
        f"{RES}_other.png",
        f"{RES}_mask_001.png",
        f"{RES}_alpha",
        "res_000000000000_alpha.png",
        f"{RES}/alpha.png",
        f"files/{RES}/alpha.png",
        "%2e%2e%2f%2e%2e%2fetc%2fpasswd",
    ],
)
def test_file_not_served(result, file_id):
    r = client.get(f"/api/v1/files/{file_id}")
    assert r.status_code == 404 and r.json()["code"] == "IMAGE_NOT_FOUND"
    assert r.headers["cache-control"] == "no-cache"


def test_uploaded_image_not_served():
    r = client.get(f"/api/v1/files/{upload()}.jpg")
    assert r.status_code == 404


def test_expired_file(result):
    old = result.stat().st_mtime - images.TTL_S - 1
    os.utime(result, (old, old))
    assert client.get(f"/api/v1/files/{RES}_alpha.png").status_code == 404


def test_link_out_of_files_not_served(root, tmp_path_factory):
    outside = tmp_path_factory.mktemp("outside")
    Image.new("L", (5, 5)).save(outside / "alpha.png")
    os.symlink(outside, root / "files" / RES)
    assert client.get(f"/api/v1/files/{RES}_alpha.png").status_code == 404
