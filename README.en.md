# visual-grounding-studio

[한국어](README.md)

Give one image and a sentence (Korean or English): it finds and counts the target, reads the text in
the image, and cuts the target out of its background. Use it from a web UI or as an MCP tool in
Claude Code. The models are [WeVisOne-VL-4B](https://huggingface.co/tencent/WeVisOne-VL-4B) for all
tasks and [Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B) for translating
captions to Korean, both running on one GPU.

<img src="docs/images/ui_detect.jpg" width="100%" alt="The web UI after a detect run: four labelled boxes on a breakfast plate and the list of found boxes">

Web UI (Korean): detect · 바나나, 식빵, 소시지, 컵 → 4 boxes, 2.3 s

## Result examples

Each result below comes from one sentence (run on one RTX 3090, drawn the way the web UI and the
MCP tool draw results).

<table>
  <tr>
    <td valign="top" width="50%"><b>refer</b> · "가운데 빨간 의자" (the red chair in the middle) → 1 box<br><img src="docs/images/result_refer.jpg" width="100%" alt="refer result: one box on the middle red chair"></td>
    <td valign="top" width="50%"><b>point</b> · "사과" (apple) → 21 points<br><img src="docs/images/result_point.jpg" width="100%" alt="point result: a point on each apple in a basket"></td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>count</b> · "달걀" (eggs), box mode → 6<br><img src="docs/images/result_count.jpg" width="100%" alt="count result: a box on each of six eggs in a carton"></td>
    <td valign="top" width="50%"><b>ocr</b> · all text → CAUTION / OVERHEAD / WORK<br><img src="docs/images/result_ocr.jpg" width="100%" alt="ocr result: boxes on the three lines of a caution sign"></td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>matte</b> · "개" (dog) → cut-out PNG (checkerboard = transparent)<br><img src="docs/images/result_matte.jpg" width="100%" alt="matte result: a dog cut out on a checkerboard"></td>
    <td valign="top" width="50%"><b>segment</b> · "개" (dog) → mask<br><img src="docs/images/result_segment.jpg" width="100%" alt="segment result: a mask over the dog"></td>
  </tr>
</table>

The examples show what the service does; they are not an accuracy measurement. Photo sources are in
[License](#license).

## Features

| Task | You give | You get |
| --- | --- | --- |
| `refer` | a sentence | box |
| `detect` | 1–20 categories | boxes per category |
| `point` | categories or a sentence | points |
| `count` | a sentence (box or point mode) | the count and boxes or points |
| `ocr` | nothing (all text) or the text to find | text and boxes |
| `similar` | 1–5 reference boxes | boxes of similar objects |
| `caption` | nothing | a Korean description (translated with [Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B)) and boxes of the objects it names |
| `segment` | a sentence | boxes and a binary mask |
| `matte` | a sentence | boxes, an alpha matte and a cut-out PNG |

- One image, one task, answered synchronously. Measured in December 2026 on one RTX 3090, three runs
  each on earlier example images (not the current ones): most tasks 1.5–3.5 s, `caption` about 12 s.
- Coordinates are original image pixels after EXIF rotation. Uploaded images and result files are
  deleted after one hour.
- Sentences in Korean go to the model as they are (not translated).
- Not supported: video files, batches of images, table or paragraph layout of documents (text is
  read), GUI element locations.
- May be wrong: small objects, counts beyond a few dozen, symbols in technical drawings, special
  imagery such as thermal, sentences that give an order ("the second from the left"), reading Korean text in
  images (`ocr`).

## How it fits together

```
+-- browser
+-- Claude Code (MCP, http://<server>:8000/mcp)
|
v
app       web UI, /api/v1, /mcp, /health (no GPU)
          waiting limit, request timeout
|
v
grounder  one GPU, one request at a time
          WeVisOne-VL-4B: all tasks
          Index-Translate-2B: captions to Korean
|
v
result files  <data dir>/files/ (deleted after 1 h)
```

- `app` publishes the only host port. `grounder` has no host port.
- Images are uploaded first (`POST /api/v1/images` → `image_id`), then `POST /api/v1/ground` runs a
  task on that id. The API is in [`docs/openapi.yaml`](docs/openapi.yaml).
- The UI also works under a reverse proxy path prefix (`X-Forwarded-Prefix`).

## How it works

1. **Upload** (`POST /api/v1/images`): the size (50 MiB by default), the format (JPEG, PNG or WebP, read from the first bytes of the file) and the pixel count are checked. The image is stored upright with its EXIF rotation applied, and an `image_id` is returned.
2. **Request check** (`POST /api/v1/ground`): the inputs each task needs or does not take, and their length limits, are checked. Reference boxes must lie inside the image.
3. **Queue**: besides the one being processed, up to four requests may wait; more are refused with `BUSY` (429). Requests go to the model server one at a time. A whole request has a 180 s limit (`TIMEOUT`, 504).
4. **Model run** (grounder): WeVisOne-VL-4B runs once with the task's fixed instruction (temperature 0, at most 4096 output tokens).
5. **Output reading**: coordinates on the model's 0–1000 grid become original pixels; labels, the count and the status (`ok`, `truncated`, `invalid_output`) are set.
6. **Post-processing**: for segment and matte, the masks from the mask decoder are written as mask, alpha and cut-out PNG files. For caption, Index-Translate-2B translates the sentence and labels into Korean.
7. **Response**: the result JSON carries the file addresses. The web UI draws the result in the browser; the MCP tool also returns a preview PNG at most 1280 px on the long side. Uploaded images and result files are deleted after one hour.

| Task | Instruction given to the model | Model output | Post-processing | Result |
| --- | --- | --- | --- | --- |
| `refer` | `Locate the instances that match the following description: <sentence>.` | `<ref>…</ref><box>…</box>` | coordinates to pixels | boxes |
| `detect` | `Locate all the instances that match the following description: <cat1>. <cat2>.` | one `<ref>category</ref><box>…</box>` per category | coordinates to pixels; output blocks matched to categories | boxes per category |
| `point` | `point to: <cat1>. <cat2>` or `point to: <sentence>` | `<ref>…</ref><point>…</point>` | coordinates to pixels | points |
| `count` | box: `How many <sentence> in the image? Please count them with boxes.` / point: `How many <sentence> in the image?` | boxes or points | count = `Total number: N` when present, else the number of boxes or points | count and boxes or points |
| `ocr` | all text: `detect all the word in the box format` / find: `Locate the following text in the image: <text>` | `<ref>text read</ref><box>…</box>` | coordinates to pixels | text and boxes |
| `similar` | `Locate all similar objects in the image based on the reference boxes: <ref>object 1</ref><box>reference boxes (0–1000)</box>` | boxes | coordinates to pixels; label "비슷한 물체" (similar object) | boxes |
| `caption` | `describe the image with bounding boxes in detail` | an English sentence with `<ref>…</ref><box>…</box>` | sentence without tags; sentence and labels translated (English kept if translation fails) | Korean description and boxes |
| `segment` | `Locate the instances that match the following description and provide the alpha mattes: <sentence>.` | boxes and masks | probability ≥ 0.5 becomes 255 | boxes, binary mask PNGs |
| `matte` | same as `segment` | boxes and masks | probability as alpha; instances combined as 1 − ∏(1 − aᵢ); RGBA cut-out | boxes, alpha, cut-out PNG |

Details are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (Korean).

## Quick start

You need a Linux server with an NVIDIA GPU (24 GB class recommended: on an RTX 3090 about 13 GB after
loading both models, about 21 GB after a matte of an image with 13 people), a driver that supports
CUDA 13.0, Docker with Compose v2, the NVIDIA Container Toolkit, and about 23 GB of disk (14.3 GB of
weights, 8.7 GB of Docker images).
The full steps, checks and options are in [`INSTALL.md`](INSTALL.md) (Korean).

```bash
git clone https://github.com/neverabandon80/visual-grounding-studio.git
cd visual-grounding-studio

# data and weights (owned by uid 1000, the containers' user)
sudo mkdir -p /data/visualgrounding/models /data/visualgrounding/files
sudo chown -R "$USER" /data/visualgrounding/models
uvx --from huggingface_hub hf download tencent/WeVisOne-VL-4B \
  --revision 6b44a45873b4bbc7dca383922504430dc60eca23 \
  --local-dir /data/visualgrounding/models/WeVisOne-VL-4B
uvx --from huggingface_hub hf download IndexTeam/Index-Translate-2B \
  --revision 9bc08445315723eb9b77d1b93505915eb03c3f01 \
  --local-dir /data/visualgrounding/models/Index-Translate-2B
sudo chown -R 1000:1000 /data/visualgrounding

cp -n docker/.env.example docker/.env
# then set VISUALGROUNDING_PUBLIC_URL in docker/.env to http://<server address>:8000

docker compose -f docker/compose.yaml build grounder app
docker compose -f docker/compose.yaml up -d grounder app
curl -s localhost:8000/health   # wait for {"status":"ok","model":"loaded",...}
```

Then open `http://<server address>:8000/` and pick an example image.

<img src="docs/images/ui_start.jpg" width="100%" alt="The web UI on first open: image drop area, task choices and three example cards">

To use it from Claude Code:

```bash
claude mcp add --transport http --scope user visualgrounding \
  http://<server address>:8000/mcp
```

See [`docs/MCP.md`](docs/MCP.md) (Korean) for what to ask and what the tool returns.

## Security

- **No authentication.** The web UI, the API and MCP are open to anyone who can reach the port. Run
  it on a trusted network, or put an authenticating reverse proxy in front of it.
- **`image_url` is off by default.** When enabled (`VG_IMAGE_URL_ALLOWED_NETS`), the server fetches
  URLs on a user's behalf; list only the networks of image servers you trust (server-side request
  forgery risk). Loopback, link-local and the server's own address are always refused, and redirects
  are not followed. See section 10 of [`INSTALL.md`](INSTALL.md#10-보안) (Korean).
- Uploaded images and result files can be fetched by anyone who knows their address until they are
  deleted (one hour by default).

To report a security problem, see [`SECURITY.md`](SECURITY.md).

## Development

See [`CONTRIBUTING.md`](CONTRIBUTING.md) (Korean): tests without a GPU, the end-to-end tests with a
fake model server, and the project layout. Tools for checking a running server are in
[`eval/README.md`](eval/README.md).

## License

- **Code:** Apache License 2.0, see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
- **Model weights:** not included in this repository; you download them yourself. WeVisOne-VL-4B and
  Index-Translate-2B are published under Apache-2.0 on their model cards. For training data and use
  conditions, see each model card and the authors' documents. The model server image installs the
  [WeVisOne-VL code](https://github.com/Tencent/WeVisOne-VL) (Apache-2.0) at build time.
- **Example images** (`frontend/src/gallery/`): each under its own license.

  | File | Source | License | Author | Changes |
  | --- | --- | --- | --- | --- |
  | `wm_red_chairs.jpg` | [Wikimedia Commons: Red chairs.jpg](https://commons.wikimedia.org/wiki/File:Red_chairs.jpg) | CC0 | www.Pixel.la Free Stock Photos | resized |
  | `wm_apples_basket.jpg` | [Wikimedia Commons: Apples in basket 2018 G1.jpg](https://commons.wikimedia.org/wiki/File:Apples_in_basket_2018_G1.jpg) | Public domain | George Chernilevsky | resized |
  | `wm_eggs.jpg` | [Wikimedia Commons: 6-Pack-Chicken-Eggs.jpg](https://commons.wikimedia.org/wiki/File:6-Pack-Chicken-Eggs.jpg) | Public domain | Evan-Amos | resized |
  | `wm_caution_sign.jpg` | [Wikimedia Commons: Caution Overhead Work sign.jpg](https://commons.wikimedia.org/wiki/File:Caution_Overhead_Work_sign.jpg) | CC0 | The Navigators | resized |
  | `wm_loose_screws.jpg` | [Wikimedia Commons: Vis en vrac.JPG](https://commons.wikimedia.org/wiki/File:Vis_en_vrac.JPG) | Public domain | Medjaï | — |
  | `wp_dog.jpg` | [WordPress Photo Directory: 285665d8f2](https://wordpress.org/photos/photo/285665d8f2/) | CC0 (WordPress Photo Directory) | Yam B Chhetri | resized |
  | `wm_potted_plant.jpg` | [Wikimedia Commons: Potted plant. (Maceta).jpg](https://commons.wikimedia.org/wiki/File:Potted_plant._%28Maceta%29.jpg) | CC0 | Omar García | cropped, resized |
  | `wp_breakfast.jpg` | [WordPress Photo Directory: 5986833fa4](https://wordpress.org/photos/photo/5986833fa4/) | CC0 (WordPress Photo Directory) | Patrick Lumumba | resized |
  | `tless_0090.jpg` | [T-LESS dataset](https://bop.felk.cvut.cz/datasets/) | CC BY 4.0 | T. Hodaň et al. | — |

  "Resized": to at most 2048 px on the long side. Every image is saved again without metadata, and
  its thumbnail in `thumbs/` is the same image reduced to 320 px wide.

- Fonts: IBM Plex Sans KR and IBM Plex Mono, SIL Open Font License 1.1
  ([`frontend/public/licenses/`](frontend/public/licenses/)).
