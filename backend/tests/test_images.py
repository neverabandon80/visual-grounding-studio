"""POST /images, image_url and TTL. Images are made here; big ones are headers only."""

import asyncio
import ipaddress
import os
import struct
import time
import warnings
import zlib
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.errors import ApiError
from app.main import app
from app.services import images

URL = "/api/v1/images"
ORIENTATION = 0x0112


@pytest.fixture
def root(tmp_path, monkeypatch):
    monkeypatch.setattr(images, "DATA_ROOT", str(tmp_path))
    return tmp_path


@pytest.fixture
def client(root):
    return TestClient(app)


def encoded(fmt="JPEG", size=(200, 100), orientation=None):
    im = Image.effect_noise(size, 64).convert("RGB")
    out = BytesIO()
    kw = {}
    if orientation:
        exif = im.getexif()
        exif[ORIENTATION] = orientation
        kw["exif"] = exif
    im.save(out, fmt, **kw)
    return out.getvalue()


def png_header(width, height):
    """A valid PNG start declaring a size it does not contain."""

    def chunk(kind, body):
        crc = zlib.crc32(kind + body)
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\0" * 16)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", idat)
        + chunk(b"IEND", b"")
    )


def jpeg_declaring(width, height):
    data = bytearray(encoded())
    sof = data.index(b"\xff\xc0")
    data[sof + 5 : sof + 9] = struct.pack(">HH", height, width)
    return bytes(data)


def upload(client, data, name="a.jpg"):
    return client.post(URL, files={"file": (name, data, "image/jpeg")})


def assert_error(r, status, code):
    assert r.status_code == status, r.text
    assert r.json()["code"] == code and r.json()["message"]
    assert r.headers["cache-control"] == "no-cache"


def stored(root, image_id):
    return next((root / "files").glob(f"{image_id}.*"))


# ---- upload


def test_upload_returns_image_info(client, root):
    data = encoded()
    r = upload(client, data)
    assert r.status_code == 201 and r.headers["cache-control"] == "no-cache"
    j = r.json()
    assert set(j) == {"image_id", "width", "height", "expires_at"}
    assert (j["width"], j["height"]) == (200, 100) and j["expires_at"].endswith("Z")
    assert stored(root, j["image_id"]).read_bytes() == data  # no rotation: as received
    assert images.image_path(j["image_id"]) == f"files/{j['image_id']}.jpg"


@pytest.mark.parametrize(
    ("fmt", "ext"), [("JPEG", "jpg"), ("PNG", "png"), ("WEBP", "webp")]
)
def test_exif_rotated_size_and_no_orientation_left(client, root, fmt, ext):
    r = upload(client, encoded(fmt, orientation=6))
    assert r.status_code == 201
    j = r.json()
    assert (j["width"], j["height"]) == (100, 200)
    path = stored(root, j["image_id"])
    assert path.suffix == f".{ext}"
    with Image.open(path) as im:
        assert im.size == (100, 200) and im.format == fmt
        assert im.getexif().get(ORIENTATION, 1) == 1


def test_format_is_from_content_not_name(client, root):
    r = upload(client, encoded("PNG"), name="wrong.jpg")
    assert r.status_code == 201
    assert stored(root, r.json()["image_id"]).suffix == ".png"
    assert_error(upload(client, b"just some text"), 415, "UNSUPPORTED_MEDIA")
    assert_error(upload(client, b""), 415, "UNSUPPORTED_MEDIA")
    gif = BytesIO()
    Image.new("P", (4, 4)).save(gif, "GIF")
    assert_error(upload(client, gif.getvalue()), 415, "UNSUPPORTED_MEDIA")


def test_broken_images(client):
    data = encoded(size=(400, 400))
    assert_error(upload(client, data[: len(data) // 2]), 422, "INVALID_IMAGE")
    assert_error(upload(client, b"\xff\xd8\xff" + b"x" * 64), 422, "INVALID_IMAGE")


def test_missing_file_field_and_not_multipart(client):
    assert_error(client.post(URL, data={"x": "1"}), 400, "INVALID_REQUEST")
    assert_error(client.post(URL, json={"file": "x"}), 400, "INVALID_REQUEST")


def test_bad_multipart_body(client):
    r = client.post(
        URL, content=b"garbage", headers={"content-type": "multipart/form-data"}
    )
    assert_error(r, 400, "INVALID_REQUEST")


def test_bytes_over_limit(client, root, monkeypatch):
    monkeypatch.setattr(images, "MAX_BYTES", 1000)
    data = encoded(size=(400, 400))
    assert len(data) > 1000
    assert_error(upload(client, data), 413, "IMAGE_TOO_LARGE")  # exact file size
    big = b"x" * (2 * 1024 * 1024)
    assert_error(upload(client, big), 413, "IMAGE_TOO_LARGE")  # Content-Length
    assert not (root / "files").exists()


def test_chunked_body_over_limit_is_stopped(client, monkeypatch):
    monkeypatch.setattr(images, "MAX_BYTES", 1000)

    def body():
        yield b"--b\r\n" + b"x" * (2 * 1024 * 1024)

    r = client.post(
        URL,
        content=body(),
        headers={"content-type": "multipart/form-data; boundary=b"},
    )
    assert_error(r, 413, "IMAGE_TOO_LARGE")


def test_pixels_over_limit_from_header(client, monkeypatch):
    monkeypatch.setattr(images, "MAX_PIXELS", 10_000)
    assert_error(upload(client, encoded(size=(200, 100))), 413, "IMAGE_TOO_LARGE")


# ---- decompression bomb


@pytest.mark.parametrize(
    "data", [png_header(20_000, 20_000), jpeg_declaring(60_000, 60_000)]
)
def test_bomb_refused_and_server_keeps_working(client, data):
    assert_error(upload(client, data), 413, "IMAGE_TOO_LARGE")
    assert upload(client, encoded()).status_code == 201
    assert client.get("/health").status_code in (200, 503)


def test_bomb_warning_as_error_is_413(root):
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with pytest.raises(ApiError) as e:
            images.store(
                png_header(12_000, 10_000)
            )  # between the warning and the error
    assert e.value.status == 413 and e.value.code == "IMAGE_TOO_LARGE"


# ---- image_id


def test_image_path_expired_or_unknown(client, root):
    image_id = upload(client, encoded()).json()["image_id"]
    path = stored(root, image_id)
    old = time.time() - images.TTL_S - 1
    os.utime(path, (old, old))
    for bad in (image_id, "img_000000000000", "../x", "img_abc", ""):
        with pytest.raises(ApiError) as e:
            images.image_path(bad)
        assert e.value.status == 404 and e.value.code == "IMAGE_NOT_FOUND"
    assert path.exists()  # expired before the sweep has run


def test_expires_at_is_mtime_plus_ttl(client, root):
    j = upload(client, encoded()).json()
    mtime = stored(root, j["image_id"]).stat().st_mtime
    assert j["expires_at"] == images._expires_at(mtime)


# ---- image_url


@pytest.fixture
def net(root, monkeypatch):
    """A fake network: names resolve to 10.1.2.3 (allowed: 10.0.0.0/8), responses come from
    `net.handler`."""
    monkeypatch.setattr(images, "ALLOWED_NETS", [ipaddress.ip_network("10.0.0.0/8")])

    net = SimpleNamespace(
        handler=lambda request: httpx.Response(200, content=encoded()), calls=[]
    )

    async def resolve(host, port):
        return ["10.1.2.3"]

    def transport(request):
        net.calls.append(request)
        return net.handler(request)

    monkeypatch.setattr(images, "_resolve", resolve)
    monkeypatch.setattr(images, "_transport", httpx.MockTransport(transport))
    return net


def fetch(url):
    return asyncio.run(images.fetch_url(url))


def assert_url_failed(url):
    with pytest.raises(ApiError) as e:
        fetch(url)
    assert e.value.status == 422 and e.value.code == "IMAGE_URL_FAILED"


def test_url_ok_connects_to_the_checked_address(net, root):
    j = fetch("https://img.example:8443/a.jpg")
    assert (j["width"], j["height"]) == (200, 100)
    request = net.calls[0]
    assert request.url.host == "10.1.2.3" and request.url.port == 8443
    assert request.headers["host"] == "img.example:8443"
    assert request.extensions["sni_hostname"] == "img.example"
    assert images.image_path(j["image_id"]).startswith("files/img_")


@pytest.mark.parametrize(
    "url", ["ftp://img.example/a.jpg", "file:///etc/passwd", "http://", "not a url"]
)
def test_url_scheme_refused(net, url):
    assert_url_failed(url)
    assert net.calls == []


@pytest.mark.parametrize(
    "ip",
    ["127.0.0.1", "169.254.169.254", "172.18.0.2", "192.168.0.1", "8.8.8.8", "::1"],
)
def test_url_outside_allowed_range_refused(net, monkeypatch, ip):
    async def resolve(host, port):
        return [ip]

    monkeypatch.setattr(images, "_resolve", resolve)
    assert_url_failed("http://x.example/a.jpg")
    assert net.calls == []


def test_url_own_address_refused(net, monkeypatch):
    async def resolve(host, port):
        return ["10.0.0.5"]

    monkeypatch.setattr(images, "_resolve", resolve)
    monkeypatch.setattr(images, "PUBLIC_URL", "http://10.0.0.5:8000")
    assert_url_failed("http://self.example/a.jpg")
    assert net.calls == []


def test_url_off_when_no_network_is_allowed(net, monkeypatch):
    monkeypatch.setattr(images, "ALLOWED_NETS", [])
    with pytest.raises(ApiError) as e:
        fetch("http://img.example/a.jpg")
    assert e.value.status == 422 and "받지 않습니다" in e.value.message
    assert net.calls == []


def test_url_any_bad_address_refuses_the_name(net, monkeypatch):
    async def resolve(host, port):
        return ["10.1.2.3", "8.8.8.8"]

    monkeypatch.setattr(images, "_resolve", resolve)
    assert_url_failed("http://x.example/a.jpg")
    assert net.calls == []


def test_url_name_not_found(net, monkeypatch):
    async def resolve(host, port):
        raise OSError("no such host")

    monkeypatch.setattr(images, "_resolve", resolve)
    assert_url_failed("http://x.example/a.jpg")


def test_url_redirect_not_followed(net):
    net.handler = lambda request: httpx.Response(
        302, headers={"location": "http://10.9.9.9/a.jpg"}
    )
    assert_url_failed("http://x.example/a.jpg")
    assert len(net.calls) == 1


def test_url_error_status(net):
    net.handler = lambda request: httpx.Response(404)
    assert_url_failed("http://x.example/a.jpg")


def test_url_declared_size_over_limit(net, monkeypatch):
    monkeypatch.setattr(images, "MAX_BYTES", 1000)
    net.handler = lambda request: httpx.Response(
        200, headers={"content-length": "5000"}, content=b"x" * 5000
    )
    assert_url_failed("http://x.example/a.jpg")


def test_url_stream_over_limit_is_cut(net, monkeypatch):
    monkeypatch.setattr(images, "MAX_BYTES", 1000)
    sent = []

    async def endless():
        for _ in range(10_000):
            sent.append(1)
            yield b"x" * 500

    net.handler = lambda request: httpx.Response(200, content=endless())
    assert_url_failed("http://x.example/a.jpg")
    assert len(sent) < 10


def test_url_too_slow_is_cut(net, monkeypatch):
    monkeypatch.setattr(images, "URL_TIMEOUT_S", 0.05)

    async def slow():
        yield b"x"
        await asyncio.sleep(30)
        yield b"y"

    net.handler = lambda request: httpx.Response(200, content=slow())
    started = time.monotonic()
    assert_url_failed("http://x.example/a.jpg")
    assert time.monotonic() - started < 5


def test_url_content_gets_the_same_checks(net):
    net.handler = lambda request: httpx.Response(200, content=b"text")
    with pytest.raises(ApiError) as e:
        fetch("http://x.example/a.txt")
    assert e.value.status == 415


# ---- TTL


def age(path):
    old = time.time() - images.TTL_S - 10
    os.utime(path, (old, old), follow_symlinks=False)


def test_sweep_deletes_only_expired_entries_in_files(root):
    files = root / "files"
    (files / "res_old").mkdir(parents=True)
    (files / "res_old" / "alpha.png").write_bytes(b"x")
    (files / "img_old.jpg").write_bytes(b"x")
    (files / "img_new.jpg").write_bytes(b"x")
    (root / "smoke").mkdir()
    (root / "smoke" / "a.jpg").write_bytes(b"x")
    (root / "models").mkdir()
    (root / "models" / "w.pt").write_bytes(b"x")
    for p in (
        files / "res_old",
        files / "img_old.jpg",
        root / "smoke" / "a.jpg",
        root / "smoke",
        root / "models" / "w.pt",
    ):
        age(p)

    assert images.sweep() == 2
    assert sorted(p.name for p in files.iterdir()) == ["img_new.jpg"]
    assert (root / "smoke" / "a.jpg").exists() and (root / "models" / "w.pt").exists()


def test_sweep_with_time_moved_forward(root):
    files = root / "files"
    files.mkdir()
    (files / "img_a.jpg").write_bytes(b"x")
    assert images.sweep() == 0
    assert images.sweep(now=time.time() + images.TTL_S + 1) == 1


def test_sweep_removes_a_symlink_but_not_its_target(root, tmp_path_factory):
    outside = tmp_path_factory.mktemp("outside")
    (outside / "keep.jpg").write_bytes(b"x")
    files = root / "files"
    files.mkdir()
    os.symlink(outside, files / "link")
    age(files / "link")
    assert images.sweep() == 1
    assert not (files / "link").is_symlink() and (outside / "keep.jpg").exists()


def test_sweep_without_files_folder(root):
    assert images.sweep() == 0


def test_app_start_sweeps(root):
    files = root / "files"
    files.mkdir()
    (files / "img_old.jpg").write_bytes(b"x")
    age(files / "img_old.jpg")
    with TestClient(app):
        pass
    assert not (files / "img_old.jpg").exists()
