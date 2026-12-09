"""eval/examples/alpha_compare.py on made-up instance alphas."""

import importlib.util
import subprocess
import sys
from pathlib import Path

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[2] / "eval" / "examples" / "alpha_compare.py"
spec = importlib.util.spec_from_file_location("alpha_compare", SCRIPT)
alpha_compare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(alpha_compare)


def alpha(values):
    img = Image.new("L", (len(values), 1))
    img.putdata(values)
    return img


def test_max_and_union():
    # Two people touching: half and half on the border pixel, one alone elsewhere.
    a = alpha([128, 128, 0, 255])
    b = alpha([128, 0, 0, 0])
    top, union = alpha_compare.combine([a, b])
    assert list(top.get_flattened_data()) == [128, 128, 0, 255]
    first, *rest = union.get_flattened_data()
    assert rest == [128, 0, 255]
    assert first in (191, 192)  # 1 - 0.5 * 0.5 = 0.75


def test_overlap_row_counts_the_border():
    a = alpha([128, 51, 255, 0])
    b = alpha([128, 51, 0, 255])
    row, _, _ = alpha_compare.overlap_row("two", [a, b])
    assert row["instances"] == 2 and row["overlap_px"] == 2
    assert row["max_below_half"] == 1  # 0.2 stays below half; 0.5 does not
    assert row["union_below_half"] == 1  # 0.2 and 0.2 make 0.36
    assert row["diff_max"] in (63, 64)


def test_run_on_folders(tmp_path):
    two = tmp_path / "matte_two"
    one = tmp_path / "matte_one"
    two.mkdir()
    one.mkdir()
    alpha([128, 128, 0, 255]).save(two / "mask_00_00.png")
    alpha([128, 0, 0, 0]).save(two / "mask_01_00.png")
    alpha([255, 0, 0, 0]).save(one / "mask_00_00.png")
    out = tmp_path / "out"
    done = subprocess.run(
        [sys.executable, "-I", str(SCRIPT), str(two), str(one), "--out", str(out)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "matte_one: 인스턴스 1개" in done.stdout
    assert sorted(p.name for p in out.iterdir()) == ["matte_two.png", "overlap.csv"]
    lines = (out / "overlap.csv").read_text(encoding="utf-8").splitlines()
    assert lines[0].startswith("id,instances,overlap_px") and lines[1].startswith(
        "matte_two,2,1,"
    )
