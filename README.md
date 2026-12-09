# visual-grounding-studio

[한국어](README.ko.md)

Self-hosted visual grounding: give one image and a sentence (Korean or English), get back where the
target is (boxes and points in original pixels), how many there are, the text in the image, masks,
and a cut-out PNG with a transparent background. Use it from a web UI or as an MCP tool in Claude
Code. The model is [WeVisOne-VL-4B](https://huggingface.co/tencent/WeVisOne-VL-4B) on one GPU;
caption output is translated to Korean with
[Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B).

The web UI and its guide text are in Korean.

## Features

| Task | You give | You get |
| --- | --- | --- |
| `refer` | a sentence | box |
| `detect` | 1–20 categories | boxes per category |
| `point` | categories or a sentence | points |
| `count` | a sentence, box or point mode | the count and boxes or points |
| `ocr` | nothing (all text) or the text to find | text and boxes |
| `similar` | 1–5 example boxes | boxes of similar objects |
| `caption` | nothing | a Korean description and boxes of the objects it names |
| `segment` | a sentence | boxes and a binary mask |
| `matte` | a sentence | boxes, an alpha matte and a cut-out PNG |

- One image, one task, answered synchronously. On one RTX 3090 most tasks take 1–4.5 s; `caption`
  about 14 s.
- Coordinates are original image pixels after EXIF rotation. Uploaded images and result files are
  deleted after one hour.
- Queries in Korean go to the model as they are (not translated).
- Not covered: video files, batches of images, table or paragraph layout of documents (text is
  read), GUI element locations. Small objects, counts beyond a few dozen, drawing symbols, special
  imagery such as thermal, ordinal queries ("the second from the left") and Korean text may be
  wrong.

## How it fits together

```
browser ------------------------------+
Claude Code (MCP, http://<server>:8000/mcp) --+--> app  (web UI, /api/v1, /mcp, /health; no GPU)
                                                     |  waiting limit, request timeout
                                                     v
                                                grounder (WeVisOne-VL on one GPU, one request at a time)
                                                     |
                                    result files under <data dir>/files/ (deleted after 1 h)
```

- `app` publishes the only host port. `grounder` has no host port.
- Images are uploaded first (`POST /api/v1/images` → `image_id`), then `POST /api/v1/ground` runs a
  task on that id. The API is in [`docs/openapi.yaml`](docs/openapi.yaml).
- The UI also works under a reverse proxy path prefix (`X-Forwarded-Prefix`).

## Quick start

Needs a Linux server with an NVIDIA GPU (24 GB class recommended: on an RTX 3090 about 13 GB after
loading, about 21 GB after a crowded matte), a driver that supports CUDA 13.0, Docker with Compose
v2, the NVIDIA Container Toolkit and about 15 GB for the weights. The full steps, checks and
options are in [`INSTALL.md`](INSTALL.md) (Korean).

```bash
git clone https://github.com/neverabandon80/visual-grounding-studio.git
cd visual-grounding-studio

# data and weights (owned by uid 1000, the containers' user)
sudo mkdir -p /data/visualgrounding/models /data/visualgrounding/files
sudo chown -R "$USER" /data/visualgrounding/models
uvx --from huggingface_hub hf download tencent/WeVisOne-VL-4B \
  --revision 6b44a45873b4bbc7dca383922504430dc60eca23 --local-dir /data/visualgrounding/models/WeVisOne-VL-4B
uvx --from huggingface_hub hf download IndexTeam/Index-Translate-2B \
  --revision 9bc08445315723eb9b77d1b93505915eb03c3f01 --local-dir /data/visualgrounding/models/Index-Translate-2B
sudo chown -R 1000:1000 /data/visualgrounding

# settings: set VISUALGROUNDING_PUBLIC_URL to http://<server address>:8000
cp -n docker/.env.example docker/.env

docker compose -f docker/compose.yaml build grounder app
docker compose -f docker/compose.yaml up -d grounder app
curl -s localhost:8000/health   # wait for {"status":"ok","model":"loaded",...}
```

Then open `http://<server address>:8000/` and try an example card. To use it from Claude Code:

```bash
claude mcp add --transport http --scope user visualgrounding http://<server address>:8000/mcp
```

See [`docs/MCP.md`](docs/MCP.md) (Korean) for what to ask and what the tool returns.

## Security

- **No authentication.** The web UI, the API and MCP are open to anyone who can reach the port. Run
  it on a trusted network, or put an authenticating reverse proxy in front of it.
- **`image_url` is off by default.** When enabled (`VG_IMAGE_URL_ALLOWED_NETS`), the server fetches
  URLs on a user's behalf; list only the networks of image servers you trust (server-side request
  forgery risk). Loopback, link-local and the server's own address are always refused, and redirects
  are not followed. See `INSTALL.md`, section 10.
- Uploaded images and result files can be fetched by anyone who knows their address until they are
  deleted (one hour by default).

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

  | File | Source | License | Author |
  | --- | --- | --- | --- |
  | `tless_0090.jpg` (and its thumbnail) | [T-LESS dataset](https://bop.felk.cvut.cz/datasets/) | CC BY 4.0 | T. Hodaň et al. |

  The thumbnail is a 320 px reduction of the image.

- Fonts: IBM Plex Sans KR and IBM Plex Mono, SIL Open Font License 1.1
  ([`frontend/public/licenses/`](frontend/public/licenses/)).
