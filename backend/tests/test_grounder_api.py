"""POST /internal/ground with a fake engine (no model needed): paths, errors, OOM, EXIF."""

import os
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from grounder import main


class FakeEngine:
    def __init__(
        self,
        response="<ref>dog</ref><box><0><0><500><500></box>",
        masks=None,
        fail=None,
    ):
        self.response, self.masks, self.fail, self.calls = (
            response,
            masks or [],
            fail,
            [],
        )

    def tokenizer(self, text, add_special_tokens=False):
        return {"input_ids": text.split()}

    def predict(self, image, **kw):
        self.calls.append((image.size, kw))
        if self.fail:
            e, self.fail = self.fail, None  # fail once
            raise e
        return SimpleNamespace(response=self.response, prompt="p", masks=self.masks)


@pytest.fixture
def root(tmp_path, monkeypatch):
    data = tmp_path / "data"
    (data / "files").mkdir(parents=True)
    Image.new("RGB", (200, 100)).save(data / "files" / "a.jpg")
    monkeypatch.setattr(main, "DATA_ROOT", str(data))
    monkeypatch.setitem(main.state, "model", "loaded")
    return data


@pytest.fixture(autouse=True)
def no_translator(monkeypatch):
    monkeypatch.setattr(main, "translator", None)


@pytest.fixture
def client():
    return TestClient(main.app)


def use(monkeypatch, fake):
    monkeypatch.setattr(main, "engine", fake)
    return fake


def post(client, **body):
    return client.post(
        "/internal/ground",
        json={"image": "files/a.jpg", "task": "refer", "query": "dog", **body},
    )


def test_ok(root, client, monkeypatch):
    use(monkeypatch, FakeEngine())
    r = post(client)
    assert r.status_code == 200
    j = r.json()
    assert (
        j["status"] == "ok"
        and j["found"]
        and j["image"] == {"width": 200, "height": 100}
    )
    assert j["items"] == [{"label": "dog", "boxes": [[0, 0, 100, 50]], "points": []}]
    assert j["prompt_used"] == "p" and j["raw_output"].startswith("<ref>")


@pytest.mark.parametrize(
    "image",
    ["/etc/passwd", "../a.jpg", "files/../../a.jpg", "files/../../../etc/passwd", ""],
)
def test_outside_root_refused(root, client, monkeypatch, image):
    fake = use(monkeypatch, FakeEngine())
    r = post(client, image=image)
    assert r.status_code == 400 and r.json()["code"] == "INVALID_REQUEST"
    assert fake.calls == []


def test_symlink_outside_refused(root, client, monkeypatch, tmp_path):
    use(monkeypatch, FakeEngine())
    Image.new("RGB", (5, 5)).save(tmp_path / "outside.jpg")
    os.symlink(tmp_path / "outside.jpg", root / "files" / "link.jpg")
    os.symlink(tmp_path, root / "files" / "dirlink")
    assert post(client, image="files/link.jpg").status_code == 400
    assert post(client, image="files/dirlink/outside.jpg").status_code == 400


def test_missing_and_invalid_image(root, client, monkeypatch):
    use(monkeypatch, FakeEngine())
    r = post(client, image="files/none.jpg")
    assert r.status_code == 404 and r.json()["code"] == "IMAGE_NOT_FOUND"
    (root / "files" / "bad.jpg").write_bytes(b"not an image")
    r = post(client, image="files/bad.jpg")
    assert r.status_code == 422 and r.json()["code"] == "INVALID_IMAGE"


def test_bad_request_fields(root, client, monkeypatch):
    use(monkeypatch, FakeEngine())
    assert (
        post(client, task="detect").json()["code"] == "INVALID_REQUEST"
    )  # no categories
    assert post(client, task="nope").status_code == 400


def test_not_loaded(root, client, monkeypatch):
    monkeypatch.setitem(main.state, "model", "loading")
    r = post(client)
    assert r.status_code == 503 and r.json()["code"] == "MODEL_NOT_READY"


def test_oom_ends_only_that_request(root, client, monkeypatch):
    oom = type("OutOfMemoryError", (RuntimeError,), {})(
        "CUDA out of memory. Tried to allocate 12.00 GiB"
    )
    fake = use(monkeypatch, FakeEngine(fail=oom))
    r = post(client, task="matte", query="사람")
    assert (
        r.status_code == 500
        and r.json()["code"] == "MODEL_ERROR"
        and "CUDA out of memory" in r.json()["message"]
    )
    r = post(client)
    assert r.status_code == 200 and r.json()["status"] == "ok"
    assert len(fake.calls) == 2
    assert client.get("/internal/health").json()["model"] == "loaded"


def test_other_engine_error(root, client, monkeypatch):
    use(monkeypatch, FakeEngine(fail=ValueError("x")))
    r = post(client)
    assert r.status_code == 500 and r.json()["code"] == "MODEL_ERROR"


def test_truncated_keeps_items(root, client, monkeypatch):
    use(
        monkeypatch,
        FakeEngine(
            "<ref>dog</ref><box><0><0><500><500></box>, <ref>dog</ref><box><1><1><5"
        ),
    )
    monkeypatch.setattr(main, "MAX_TOKENS", 2)  # the fake tokenizer counts 2 words
    j = post(client).json()
    assert (
        j["status"] == "truncated"
        and j["found"]
        and j["items"][0]["boxes"] == [[0, 0, 100, 50]]
    )


def test_invalid_output(root, client, monkeypatch):
    use(monkeypatch, FakeEngine("I see a dog."))
    j = post(client).json()
    assert j["status"] == "invalid_output" and j["items"] == [] and not j["found"]
    assert j["raw_output"] == "I see a dog."


def test_exif_rotated_size(root, client, monkeypatch):
    fake = use(monkeypatch, FakeEngine())
    im = Image.new("RGB", (200, 100))
    exif = im.getexif()
    exif[0x0112] = 6  # rotate 90°: the upright image is 100×200
    im.save(root / "files" / "rot.jpg", exif=exif)
    j = post(client, image="files/rot.jpg").json()
    assert j["image"] == {"width": 100, "height": 200} and fake.calls[0][0] == (
        100,
        200,
    )
    assert j["items"][0]["boxes"] == [[0, 0, 50, 100]]


def test_matte_files_and_engine_args(root, client, monkeypatch):
    mask = np.zeros((100, 200), np.float32)
    mask[:50, :100] = 0.8
    fake = use(
        monkeypatch,
        FakeEngine("<ref>사람</ref><box><0><0><500><500><OBJ></box>", masks=[mask]),
    )
    j = post(client, task="matte", query="사람").json()
    assert (
        fake.calls[0][1]["task"] == "matting"
        and fake.calls[0][1]["decode_matting"] is True
    )
    rel = j["files"]["alpha"]
    assert (
        rel.startswith("files/res_")
        and (root / rel).is_file()
        and (root / j["files"]["cutout"]).is_file()
    )
    assert j["items"][0]["mask_files"][0].startswith("files/res_")


def test_caption_prompt_and_no_mask_decoding(root, client, monkeypatch):
    fake = use(
        monkeypatch, FakeEngine("A <ref>dog</ref><box><0><0><500><500></box> sits.")
    )
    j = post(client, task="caption", query=None).json()
    kw = fake.calls[0][1]
    assert (
        kw["task"] == "freeform"
        and kw["prompt"] == "describe the image with bounding boxes in detail"
    )
    assert kw["decode_matting"] is False and j["caption"] == "A dog sits."


class FakeTranslator:
    def __init__(self, fail=None):
        self.fail, self.calls = fail, []

    def __call__(self, sentence, labels):
        self.calls.append((sentence, labels))
        if self.fail:
            raise self.fail
        return f"번역: {sentence}", [f"한국어 {x}" for x in labels]


CAPTION = (
    "A <ref>dog</ref><box><0><0><500><500></box> and a "
    "<ref>dog</ref><box><500><0><1000><500></box> near a <ref>tree</ref><box><0><500><500><1000></box>."
)


def test_caption_translated(root, client, monkeypatch):
    use(monkeypatch, FakeEngine(CAPTION))
    fake = FakeTranslator()
    monkeypatch.setattr(main, "translator", fake)
    j = post(client, task="caption", query=None).json()
    # Same labels are merged first, so the list has one line per item.
    assert fake.calls == [("A dog and a dog near a tree.", ["dog", "tree"])]
    assert (
        j["translation"] == "ok"
        and j["caption"] == "번역: A dog and a dog near a tree."
    )
    assert [it["label"] for it in j["items"]] == ["한국어 dog", "한국어 tree"]
    assert j["items"][0]["boxes"] == [[0, 0, 100, 50], [100, 0, 200, 50]]
    assert j["raw_output"] == CAPTION


@pytest.mark.parametrize(
    "error",
    [
        RuntimeError("CUDA out of memory"),
        ValueError("x"),
        __import__("grounder.translate").translate.TranslationFailed("cut"),
    ],
)
def test_caption_translation_failure_keeps_english(root, client, monkeypatch, error):
    use(monkeypatch, FakeEngine(CAPTION))
    monkeypatch.setattr(main, "translator", FakeTranslator(fail=error))
    r = post(client, task="caption", query=None)
    assert r.status_code == 200
    j = r.json()
    assert j["translation"] == "failed" and j["status"] == "ok"
    assert j["caption"] == "A dog and a dog near a tree."
    assert [it["label"] for it in j["items"]] == ["dog", "tree"]
    # The next request still works.
    monkeypatch.setattr(main, "translator", FakeTranslator())
    assert post(client, task="caption", query=None).json()["translation"] == "ok"


def test_caption_without_translator(root, client, monkeypatch):
    use(monkeypatch, FakeEngine(CAPTION))
    j = post(client, task="caption", query=None).json()
    assert j["translation"] == "failed" and j["items"][0]["label"] == "dog"


@pytest.mark.parametrize(
    ("task", "body"),
    [
        ("refer", {"query": "dog"}),
        ("detect", {"query": None, "categories": ["dog"]}),
        ("point", {"query": "dog"}),
        ("count", {"query": "dog"}),
        ("ocr", {"query": None}),
        ("segment", {"query": "dog"}),
        ("matte", {"query": "dog"}),
        ("similar", {"query": None, "reference_boxes": [[0, 0, 10, 10]]}),
    ],
)
def test_other_tasks_not_translated(root, client, monkeypatch, task, body):
    use(monkeypatch, FakeEngine())
    fake = FakeTranslator()
    monkeypatch.setattr(main, "translator", fake)
    j = post(client, task=task, **body).json()
    assert fake.calls == [] and "translation" not in j
