"""Run example candidates against a running service (standard library only).

Each candidate of candidates.json is uploaded to /api/v1/images and run once through the MCP tool
`ground` on the product port, which answers with the result summary and the result PNG drawn by
backend/app/services/render.py (the same picture as the screen's result PNG, at most 1280px). The
segment and matte files (instance masks, combined alpha, cutout) are fetched too. A failure is
written to the candidate's folder and the run goes on.

Copy the candidate images (each candidate's "source", relative to a folder; read only) next to
this script, into images/:

  python3 -I eval/examples/run.py --stage <folder>

Then, with the service up:

  python3 -I eval/examples/run.py --base http://localhost:8000

  --only id1,id2   run only these candidates
  --out DIR        output folder (default eval/examples/out)
  --repeat N       go through the candidates N times, one round after another

Output: DIR/summary.csv (one row per candidate and round) and DIR/<id>/ with result.json (the MCP
summary), result.png, the segment/matte files, or error.txt. With --repeat 2 or more each round
writes to DIR/<id>/r<k>/, and DIR/times.csv has the median and max elapsed_ms per candidate.
"""

import argparse
import base64
import csv
import json
import shutil
import statistics
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIELDS = ("query", "categories", "mode", "reference_boxes")
COLUMNS = (
    "id",
    "group",
    "task",
    "image",
    "input",
    "status",
    "found",
    "found_n",
    "expected",
    "elapsed_ms",
    "waited_ms",
    "error",
    "run",
)


def load():
    with open(HERE / "candidates.json", encoding="utf-8") as f:
        return json.load(f)["candidates"]


def image_path(c):
    p = Path(c["image"])
    return p if p.is_absolute() else HERE / "images" / p


def stage(src_root):
    """Copy each candidate's source (relative to src_root) to images/<image>, reading only."""
    dest = HERE / "images"
    dest.mkdir(exist_ok=True)
    done = set()
    for c in load():
        if "source" not in c or c["image"] in done:
            continue
        shutil.copyfile(Path(src_root).expanduser() / c["source"], dest / c["image"])
        done.add(c["image"])
        print(f"copied {c['image']}")
    print(f"{len(done)} images in {dest}")


def post(url, data, content_type, timeout):
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": content_type,
            "Accept": "application/json, text/event-stream",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def upload(base, path):
    boundary = uuid.uuid4().hex
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{path.name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n"
    )
    body = head.encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    status, out = post(
        f"{base}/api/v1/images",
        body,
        f"multipart/form-data; boundary={boundary}",
        120,
    )
    if status not in (200, 201):
        raise RuntimeError(f"upload {status} {out}")
    return out["image_id"]


def ground(base, args):
    """tools/call ground (stateless, JSON response): (summary dict, PNG bytes or None)."""
    call = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": "ground", "arguments": args},
    }
    status, out = post(
        f"{base}/mcp", json.dumps(call).encode(), "application/json", 600
    )
    if status != 200 or "result" not in out:
        raise RuntimeError(f"mcp {status} {out}")
    content = out["result"]["content"]
    text = next(x["text"] for x in content if x["type"] == "text")
    if out["result"].get("isError"):
        raise RuntimeError(f"tool error: {text}")
    png = next((x["data"] for x in content if x["type"] == "image"), None)
    return json.loads(text), png and base64.b64decode(png)


def fetch(url, dest):
    with urllib.request.urlopen(url, timeout=120) as r:
        dest.write_bytes(r.read())


def found_n(summary):
    if summary.get("count") is not None:
        return summary["count"]
    return sum(
        len(it.get("boxes") or []) + len(it.get("points") or [])
        for it in summary["items"]
    )


def run_one(base, c, folder):
    folder.mkdir(parents=True, exist_ok=True)
    args = {"task": c["task"], "image_id": upload(base, image_path(c))}
    args.update({k: c[k] for k in FIELDS if k in c})
    summary, png = ground(base, args)
    (folder / "result.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    if png:
        (folder / "result.png").write_bytes(png)
    for i, it in enumerate(summary["items"]):
        for j, url in enumerate(it.get("mask_urls") or []):
            if url:
                fetch(url, folder / f"mask_{i:02d}_{j:02d}.png")
    for name, url in (summary.get("files") or {}).items():
        fetch(url, folder / f"{name.removesuffix('_url')}.png")
    return summary


def run_row(base, c, folder, run):
    row = {
        "id": c["id"],
        "group": c["group"],
        "task": c["task"],
        "image": c["image"],
        "input": json.dumps({k: c[k] for k in FIELDS if k in c}, ensure_ascii=False),
        "expected": c.get("expected", ""),
        "run": run,
    }
    started = time.monotonic()
    try:
        s = run_one(base, c, folder)
        row.update(
            status=s["status"],
            found=s["found"],
            found_n=found_n(s),
            elapsed_ms=s["elapsed_ms"],
            waited_ms=s.get("waited_ms", ""),
        )
    except Exception as e:  # noqa: BLE001 - one candidate's failure must not stop the run
        row["error"] = f"{type(e).__name__}: {e}"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "error.txt").write_text(row["error"], encoding="utf-8")
    print(
        f"{c['id']:<26} r{run} {row.get('status', 'ERROR'):<15} "
        f"{row.get('found_n', '-')}/{row['expected'] or '-'} "
        f"{row.get('elapsed_ms', '-')}ms ({time.monotonic() - started:.1f}s)"
        + (f"  {row['error']}" if "error" in row else ""),
        flush=True,
    )
    return row


def write_times(rows, path):
    """Median and max elapsed_ms per candidate over the rounds that ran (failed rounds left out)."""
    by_id = {}
    for r in rows:
        if "error" not in r:
            by_id.setdefault(r["id"], (r["task"], []))[1].append(r["elapsed_ms"])
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(("id", "task", "runs", "median_ms", "max_ms"))
        for id_, (task, ms) in by_id.items():
            w.writerow((id_, task, len(ms), round(statistics.median(ms)), max(ms)))


def main():
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--stage", help="copy the candidate images from this folder")
    mode.add_argument("--base", help="service URL, e.g. http://localhost:8000")
    ap.add_argument("--only", default="")
    ap.add_argument("--out", default=str(HERE / "out"))
    ap.add_argument("--repeat", type=int, default=1)
    a = ap.parse_args()
    if a.stage:
        stage(a.stage)
        return 0
    only = set(filter(None, a.only.split(",")))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    # Round after round rather than one candidate N times in a row, so a run does not follow
    # the same request.
    for k in range(1, a.repeat + 1):
        for c in load():
            if only and c["id"] not in only:
                continue
            folder = out / c["id"] / f"r{k}" if a.repeat > 1 else out / c["id"]
            rows.append(run_row(a.base.rstrip("/"), c, folder, k))
    with open(out / "summary.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, COLUMNS)
        w.writeheader()
        w.writerows(rows)
    if a.repeat > 1:
        write_times(rows, out / "times.csv")
    failed = sum(1 for r in rows if "error" in r)
    print(f"{len(rows) - failed}/{len(rows)} ran, summary in {out / 'summary.csv'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
