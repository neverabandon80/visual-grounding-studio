"""Parsing, coordinates, labels and mask files with real model responses (no model).

fixtures/model_responses.jsonl: responses WeVisOne-VL-4B gave for the WeVisOne-VL demo images, in
English and Korean, with the boxes, points and count read from them.
"""

import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from grounder import outputs as out

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "model_responses.jsonl"
RUNS = [
    json.loads(line)
    for line in FIXTURE.read_text(encoding="utf-8").splitlines()
    if line
]


def parse(text, w, h, task="detect", query=None, categories=None, truncated=False):
    blocks = out.parse_blocks(text, w, h, truncated)
    return out.build_items(
        blocks, out.assign_labels(blocks, task, query, categories, truncated)
    )


@pytest.mark.parametrize("run", RUNS, ids=[f"{r['case']}_{r['lang']}" for r in RUNS])
def test_model_responses(run):
    """Same boxes, points and count as recorded (compare by order)."""
    blocks = out.parse_blocks(run["raw_output"], run["width"], run["height"])
    items = out.build_items(blocks, [b.label for b in blocks])
    assert [(it["boxes"], it["points"]) for it in items] == [
        (it["boxes"], it["points"]) for it in run["items"]
    ]
    assert out.count_of(run["raw_output"], items) == run["count"]
    assert out.status_of(run["task"], run["raw_output"], blocks, False) == "ok"


def test_all_nine_tasks_covered():
    assert {r["task"] for r in RUNS} == {
        "refer",
        "detect",
        "point",
        "count",
        "ocr",
        "segment",
        "matte",
        "similar",
        "caption",
    }


def run_of(case, lang="en"):
    return next(r for r in RUNS if r["case"] == case and r["lang"] == lang)


def test_nothing_found():
    r = run_of("refer_absent")  # <ref>a giraffe</ref><box>none</box>
    blocks = out.parse_blocks(r["raw_output"], r["width"], r["height"])
    assert (
        len(blocks) == 1
        and parse(r["raw_output"], r["width"], r["height"], "refer", "a giraffe") == []
    )
    assert out.status_of("refer", r["raw_output"], blocks, False) == "ok"


def test_ocr_label_is_the_text():
    r = run_of("ocr_coffee")
    items = parse(r["raw_output"], r["width"], r["height"], "ocr")
    assert items[0]["label"] == "COFFEE" and "REAL" in [it["label"] for it in items]


def test_count_total_number_and_fallback():
    r = run_of("count_chess_point")  # 15 points and "Total number: 15."
    assert (
        out.count_of(
            r["raw_output"],
            parse(r["raw_output"], r["width"], r["height"], "count", "x"),
        )
        == 15
    )
    text = "<ref>cars</ref><box><1><1><2><2>,<3><3><4><4></box>"
    assert out.count_of(text, parse(text, 100, 100, "count", "cars")) == 2


def test_caption_text():
    r = run_of("caption_livingroom")
    text = out.caption_text(r["raw_output"])
    assert "neutral beige wall" in text and "<" not in text


# ---- coordinates


def test_coordinate_bounds():
    assert (
        out.to_px(0, 640) == 0
        and out.to_px(1000, 640) == 640
        and out.to_px(1000, 409) == 409
    )
    assert out.to_px(1200, 640) == 640  # out of grid -> clipped
    items = parse("<ref>a</ref><box><0><0><1000><1000></box>", 1536, 1024)
    assert items[0]["boxes"] == [[0, 0, 1536, 1024]]


def test_empty_box_dropped():
    assert parse("<ref>a</ref><box><500><10><500><20>,<1><1><2><2></box>", 100, 100)[0][
        "boxes"
    ] == [[0, 0, 0, 0]]


# ---- labels


def test_label_by_position_vase():
    """detect_livingroom ko: the 6th block came back as 花瓶 for 꽃병."""
    r = run_of("detect_livingroom", "ko")
    cats = r["categories"]
    items = parse(r["raw_output"], r["width"], r["height"], "detect", None, cats)
    assert "花瓶" in r["raw_output"]
    assert [it["label"] for it in items] == [
        c for c in cats if c in {it["label"] for it in items}
    ]
    assert "꽃병" in [it["label"] for it in items]


def test_label_single_query_automatic_cars():
    """Query 자동차, the model wrote "automatic cars" (seen with a Korean query)."""
    text = "<ref>automatic cars</ref><point><64><556>,<135><570>,<182><571></point>\nTotal number: 3."
    items = parse(text, 1000, 1000, "count", "자동차")
    assert [it["label"] for it in items] == ["자동차"] and len(items[0]["points"]) == 3


def test_label_by_text_when_block_count_differs():
    text = "<ref>Sofa </ref><box><1><1><2><2></box>, <ref>a lamp</ref><box><3><3><4><4></box>"
    items = parse(text, 100, 100, "detect", None, ["sofa", "lamp", "book"])
    assert [it["label"] for it in items] == ["sofa", "lamp"]


def test_label_unmatched_keeps_model_label():
    text = (
        "<ref>sofa</ref><box><1><1><2><2></box>, <ref>花瓶</ref><box><3><3><4><4></box>"
    )
    items = parse(text, 100, 100, "detect", None, ["sofa", "lamp", "꽃병"])
    assert [it["label"] for it in items] == ["sofa", "花瓶"]


def test_label_similar_is_fixed():
    """similar_dogs: the model wrote "object 1: Dog"."""
    r = run_of("similar_dogs")
    items = parse(r["raw_output"], r["width"], r["height"], "similar")
    assert [it["label"] for it in items] == ["비슷한 물체"] and len(
        items[0]["boxes"]
    ) == 4


def test_label_same_category_merged():
    text = (
        "<ref>dog</ref><box><1><1><2><2></box>, <ref>dogs</ref><box><3><3><4><4></box>"
    )
    items = parse(text, 100, 100, "detect", None, ["dog", "cat", "bird"])
    assert (
        len(items) == 1 and items[0]["label"] == "dog" and len(items[0]["boxes"]) == 2
    )


# ---- truncated / invalid


def test_truncated_keeps_complete_blocks():
    text = (
        "<ref>소파</ref><box><31><454><961><873></box>, <ref>쿠션</ref><box><97><460><298><585>,"
        "<109><546><333><686></box>, <ref>커피 테이블</ref><box><142><829><90"
    )
    cats = ["소파", "쿠션", "커피 테이블", "책"]
    blocks = out.parse_blocks(text, 640, 640, truncated=True)
    items = out.build_items(
        blocks, out.assign_labels(blocks, "detect", None, cats, True)
    )
    assert out.status_of("detect", text, blocks, True) == "truncated"
    assert [it["label"] for it in items] == ["소파", "쿠션"] and len(
        items[1]["boxes"]
    ) == 2


def test_truncated_count_is_from_kept_boxes():
    text = "<ref>병</ref><box><1><1><2><2>,<3><3><4><4>,<5><5><6"
    blocks = out.parse_blocks(text, 100, 100, truncated=True)
    assert blocks == []  # the only block is unclosed
    text = (
        "<ref>병</ref><box><1><1><2><2></box>, <ref>병</ref><box><3><3><4><4>,<5><5><6"
    )
    blocks = out.parse_blocks(text, 100, 100, truncated=True)
    items = out.build_items(
        blocks, out.assign_labels(blocks, "count", "병", None, True)
    )
    assert out.count_of(text, items) == 1  # fewer than the model would have written


def test_invalid_output():
    assert out.status_of("detect", "I cannot see.", [], False) == "invalid_output"
    assert out.status_of("caption", "A room.", [], False) == "ok"
    assert out.status_of("count", "Total number: 0.", [], False) == "ok"


# ---- masks


def made_mask(r):
    """A probability map the size of the image: 0 outside the first box, a left-to-right ramp
    from 0 to 1 inside it (so a threshold of 0.5 cuts it)."""
    h, w = r["height"], r["width"]
    x1, y1, x2, y2 = r["items"][0]["boxes"][0]
    yy, xx = np.mgrid[0:h, 0:w]
    inside = (xx >= x1) & (xx < x2) & (yy >= y1) & (yy < y2)
    mask = np.zeros((h, w), np.float32)
    mask[inside] = (xx[inside] - x1) / max(1, x2 - x1)
    return mask


@pytest.mark.parametrize(
    "case,task,query",
    [("segment_parasol", "segment", "parasol"), ("matte_seabreeze", "matte", "person")],
)
def test_masks_paired_and_written(tmp_path, case, task, query):
    r = run_of(case)
    mask = made_mask(r)
    assert mask.shape == (r["height"], r["width"])
    blocks = out.parse_blocks(r["raw_output"], r["width"], r["height"])
    items = out.build_items(blocks, out.assign_labels(blocks, task, query, None))
    assert items[0]["mask_index"] == [0]  # the <OBJ> box gets the first mask
    image = Image.new("RGB", (r["width"], r["height"]), (10, 20, 30))
    files = out.write_masks(
        tmp_path / "res_x", "files/res_x", image, [mask], items, task, 0.5
    )
    assert (
        items[0]["mask_files"] == ["files/res_x/mask_000.png"]
        and "mask_index" not in items[0]
    )
    inst = np.asarray(Image.open(tmp_path / "res_x" / "mask_000.png"))
    alpha = np.asarray(Image.open(tmp_path / "res_x" / "alpha.png"))
    cutout = Image.open(tmp_path / "res_x" / "cutout.png")
    assert inst.shape == alpha.shape == (r["height"], r["width"])
    assert cutout.mode == "RGBA" and cutout.size == (r["width"], r["height"])
    assert files == {
        "alpha": "files/res_x/alpha.png",
        "cutout": "files/res_x/cutout.png",
    }
    if task == "segment":
        assert set(np.unique(inst)) <= {0, 255}
        assert (inst == 255).sum() == (mask >= 0.5).sum()
    else:
        assert np.array_equal(inst, np.uint8(np.clip(mask, 0, 1) * 255))
    assert np.array_equal(np.asarray(cutout)[..., 3], alpha)


def test_masks_only_for_obj_boxes(tmp_path):
    text = "<ref>p</ref><box><0><0><500><500><OBJ>,<500><500><1000><1000></box>"
    blocks = out.parse_blocks(text, 10, 10)
    items = out.build_items(blocks, ["p"])
    assert items[0]["mask_index"] == [0, None]
    m = np.ones((10, 10), np.float32)
    out.write_masks(
        tmp_path, "files/r", Image.new("RGB", (10, 10)), [m], items, "matte", 0.5
    )
    assert items[0]["mask_files"] == ["files/r/mask_000.png", None]


def _two_overlapping(tmp_path, task, prob):
    """Two instances over the same 10x10 image; returns (instance PNGs, alpha.png)."""
    text = "<ref>p</ref><box><0><0><1000><1000><OBJ>,<0><0><1000><1000><OBJ></box>"
    blocks = out.parse_blocks(text, 10, 10)
    items = out.build_items(blocks, ["p"])
    masks = [np.full((10, 10), p, np.float32) for p in prob]
    out.write_masks(
        tmp_path, "files/r", Image.new("RGB", (10, 10)), masks, items, task, 0.5
    )
    inst = [np.asarray(Image.open(tmp_path / f"mask_{i:03d}.png")) for i in (0, 1)]
    return inst, np.asarray(Image.open(tmp_path / "alpha.png"))


def test_matte_alpha_is_union_of_instances(tmp_path):
    _, alpha = _two_overlapping(tmp_path, "matte", (0.5, 0.5))
    assert abs(int(alpha[0, 0]) - round(0.75 * 255)) <= 1  # 1 - (1 - 0.5)(1 - 0.5)


def test_segment_alpha_same_as_max(tmp_path):
    inst, alpha = _two_overlapping(tmp_path, "segment", (0.7, 0.2))
    assert np.array_equal(alpha, np.maximum(inst[0], inst[1]))
    assert set(np.unique(alpha)) <= {0, 255}


def test_single_instance_alpha_equals_instance(tmp_path):
    text = "<ref>p</ref><box><0><0><1000><1000><OBJ></box>"
    blocks = out.parse_blocks(text, 10, 10)
    items = out.build_items(blocks, ["p"])
    m = np.linspace(0, 1, 100, dtype=np.float32).reshape(10, 10)
    out.write_masks(
        tmp_path, "files/r", Image.new("RGB", (10, 10)), [m], items, "matte", 0.5
    )
    inst = np.asarray(Image.open(tmp_path / "mask_000.png"))
    assert np.array_equal(np.asarray(Image.open(tmp_path / "alpha.png")), inst)
