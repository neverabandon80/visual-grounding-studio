"""Model checks on the GPU server (standard library only).

--base calls the public API from the host: each image is uploaded to /api/v1/images, then
/api/v1/ground takes its image_id:

  python3 eval/smoke.py --base http://localhost:8000

--internal calls the model server's internal API from inside the app container (the grounder has
no host port); the script is fed on stdin:

  docker compose -f docker/compose.yaml exec -T app python - --internal http://grounder:8000 < eval/smoke.py

Images are paths under the data root: put the WeVisOne-VL demo images (its demo/examples/images/:
boys, livingroom, dogs, chess, coffee_sign, parasol, seabreeze) in <data root>/smoke/.

  --only id1,id2   run only these cases (default: all nine tasks)
  --wait           first wait until the health check says loaded (after a restart)
  --out FILE       write {case id: response} as JSON
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
import uuid

DATA_ROOT = "/data/visualgrounding"
CASES = {
    "refer": {
        "image": "smoke/boys.jpg",
        "task": "refer",
        "query": "boys holding microphone",
    },
    "detect": {
        "image": "smoke/livingroom.jpg",
        "task": "detect",
        "categories": ["소파", "쿠션", "커피 테이블", "책", "램프", "꽃병"],
    },
    "point": {"image": "smoke/dogs.jpg", "task": "point", "categories": ["dogs"]},
    "count": {
        "image": "smoke/chess.jpg",
        "task": "count",
        "query": "white chess pieces",
        "mode": "box",
    },
    "ocr": {"image": "smoke/coffee_sign.jpg", "task": "ocr"},
    "segment": {"image": "smoke/parasol.jpg", "task": "segment", "query": "parasol"},
    "matte": {"image": "smoke/seabreeze.jpg", "task": "matte", "query": "person"},
    "similar": {
        "image": "smoke/dogs.jpg",
        "task": "similar",
        "reference_boxes": [[10, 189, 410, 661]],
    },
    "caption": {"image": "smoke/livingroom.jpg", "task": "caption"},
}
NINE = list(CASES)


def call(url, body=None, timeout=600):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def upload(base, rel):
    """POST one file as multipart; returns (status, body)."""
    with open(f"{DATA_ROOT}/{rel}", "rb") as f:
        data = f.read()
    boundary = uuid.uuid4().hex
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="image"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n"
    )
    req = urllib.request.Request(
        f"{base}/api/v1/images",
        data=head.encode() + data + f"\r\n--{boundary}--\r\n".encode(),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def wait_loaded(base, public, limit_s=600):
    started = time.monotonic()
    while time.monotonic() - started < limit_s:
        try:
            status, body = call(
                f"{base}/health" if public else f"{base}/internal/health", timeout=5
            )
            print(f"health {status} {body}", flush=True)
            if body.get("model") == "loaded":
                return True
            # The public /health also says unavailable until the grounder accepts connections.
            if body.get("model") == "unavailable" and not public:
                return False
        except (urllib.error.URLError, OSError) as e:
            print(f"health -- {type(e).__name__}", flush=True)
        time.sleep(5)
    return False


def main():
    ap = argparse.ArgumentParser()
    target = ap.add_mutually_exclusive_group(required=True)
    target.add_argument(
        "--internal", help="model server base URL, e.g. http://grounder:8000"
    )
    target.add_argument("--base", help="public URL, e.g. http://localhost:8000")
    ap.add_argument("--only", default="")
    ap.add_argument("--wait", action="store_true")
    ap.add_argument("--out", default="")
    args = ap.parse_args()
    public = args.base is not None
    base = (args.base if public else args.internal).rstrip("/")
    if args.wait and not wait_loaded(base, public):
        sys.exit("model not loaded")
    ids = args.only.split(",") if args.only else NINE
    results, n_ok, uploaded = {}, 0, {}
    for cid in ids:
        if public:
            rel = CASES[cid]["image"]
            if rel not in uploaded:
                status, info = upload(base, rel)
                if status != 201:
                    print(f"{cid:<9} upload {status} {info.get('code')}", flush=True)
                    results[cid] = {"http": status, **info}
                    continue
                uploaded[rel] = info["image_id"]
            case = {k: v for k, v in CASES[cid].items() if k != "image"}
            status, body = call(
                f"{base}/api/v1/ground", {"image_id": uploaded[rel], **case}
            )
        else:
            status, body = call(f"{base}/internal/ground", CASES[cid])
        results[cid] = {"http": status, **body}
        if status == 200:
            items = body["items"]
            boxes = sum(len(it.get("boxes", [])) for it in items)
            points = sum(len(it.get("points", [])) for it in items)
            field = "mask_urls" if public else "mask_files"
            masks = sum(1 for it in items for f in it.get(field, []) if f)
            extra = f" count={body['count']}" if "count" in body else ""
            if "translation" in body:
                extra += (
                    f" translation={body['translation']} caption={body['caption'][:60]}"
                )
            labels = ",".join(it["label"] for it in items)[:80]
            print(
                f"{cid:<9} {status} status={body['status']} found={body['found']} boxes={boxes} "
                f"points={points} masks={masks}{extra} elapsed_ms={body['elapsed_ms']} labels={labels}",
                flush=True,
            )
            n_ok += body["status"] == "ok"
        else:
            print(
                f"{cid:<9} {status} {body.get('code')} {body.get('message')}",
                flush=True,
            )
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False)
    print(f"ok {n_ok}/{len(ids)}")


if __name__ == "__main__":
    main()
