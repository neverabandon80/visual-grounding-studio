# 설치

NVIDIA GPU가 있는 리눅스 서버에 visual-grounding-studio를 처음 설치하는 사람을 위한 문서다. 이 순서대로 따라 하면 `/health`가 200이 되고, 화면에서 예시 1건의 결과가 나오고, Claude Code에 MCP로 붙는다.

명령은 저장소 루트(`visual-grounding-studio/`)에서 실행한다. 서버 주소는 `192.0.2.10`으로 적었다. 자기 서버 주소로 바꾼다.

---

## 0. 요구 사양

| 항목 | 값 | 비고 |
| --- | --- | --- |
| GPU | NVIDIA GPU 한 장, VRAM 24GB급 권장 | RTX 3090에서 잰 값: 모델을 올린 직후 약 13GB, 사람이 많은 매팅 뒤 약 21GB(캐시로 남음) |
| 드라이버 | CUDA 13.0을 지원하는 NVIDIA 드라이버 | `nvidia-smi` 머리의 "CUDA Version"이 13.0 이상. 모델 서버 이미지가 CUDA 13.0 런타임이다 |
| 소프트웨어 | Docker, Docker Compose v2, NVIDIA Container Toolkit | `docker compose version`, `docker run --rm --gpus all nvidia/cuda:13.0.3-runtime-ubuntu24.04 nvidia-smi`로 확인 |
| RAM | 16GB 이상 권장 | 모델 서버 프로세스 약 10GB |
| 디스크 | 가중치 약 14.3GB + Docker 이미지 약 8.7GB | 가중치: WeVisOne-VL-4B 9.71GB, Index-Translate-2B 4.57GB. 이미지: 모델 서버 8.15GB(torch 포함), app 504MB |
| 빌드 때 외부 접속 | Docker Hub, GitHub, PyPI, npm 레지스트리 | 5장 |
| 가중치 받을 때 외부 접속 | Hugging Face | 3장. 실행 중에는 외부에 닿지 않는다(`HF_HUB_OFFLINE=1`) |

---

## 1. 저장소 받기

```bash
git clone https://github.com/neverabandon80/visual-grounding-studio.git
cd visual-grounding-studio
```

---

## 2. 데이터 폴더

두 컨테이너는 uid:gid `1000:1000`으로 돌고, 데이터 폴더(올린 이미지와 결과 파일, `files/`)와 가중치 폴더(읽기 전용)를 마운트한다. 기본 위치는 `/data/visualgrounding`과 그 아래 `models/`다. 다른 곳에 두려면 4장의 `VG_DATA_DIR`, `VG_MODELS_DIR`을 바꾼다.

```bash
sudo mkdir -p /data/visualgrounding/models /data/visualgrounding/files
sudo chown -R 1000:1000 /data/visualgrounding
ls -ld /data/visualgrounding /data/visualgrounding/*
```

확인: 소유자가 `1000 1000`(이름은 서버마다 다르게 보일 수 있다).

---

## 3. 모델 가중치

가중치는 저장소와 이미지에 넣지 않는다. Hugging Face에서 고정 revision으로 받아 가중치 폴더 아래 아래 이름으로 둔다(폴더 이름은 4장의 `VG_MODEL`, `VG_TRANSLATOR`).

| 폴더 | Hugging Face 저장소 @ revision | 크기 | 라이선스 | 용도 |
| --- | --- | --- | --- | --- |
| `WeVisOne-VL-4B` | `tencent/WeVisOne-VL-4B` @ `6b44a45873b4bbc7dca383922504430dc60eca23` | 9.71GB | Apache-2.0(모델 카드) | 그라운딩 모델. `mask_decoder.pt`가 같은 폴더에 있어야 분할·매팅이 된다 |
| `Index-Translate-2B` | `IndexTeam/Index-Translate-2B` @ `9bc08445315723eb9b77d1b93505915eb03c3f01` | 4.57GB | Apache-2.0(모델 카드) | 설명(caption) 결과를 한국어로 옮김. 없으면 4장에서 `VG_TRANSLATOR=`로 비우고, 설명은 영어로 나온다 |

학습 데이터와 사용 조건은 각 모델 카드와 원 저자 문서를 본다.

받는 명령(`uv`가 있으면 `uvx`로 `hf` 명령을 바로 쓴다. 없으면 `pip install huggingface_hub` 뒤 `hf download …`):

```bash
M=/data/visualgrounding/models
sudo chown "$USER" "$M"
uvx --from huggingface_hub hf download tencent/WeVisOne-VL-4B \
  --revision 6b44a45873b4bbc7dca383922504430dc60eca23 --local-dir "$M/WeVisOne-VL-4B"
uvx --from huggingface_hub hf download IndexTeam/Index-Translate-2B \
  --revision 9bc08445315723eb9b77d1b93505915eb03c3f01 --local-dir "$M/Index-Translate-2B"
sudo chown -R 1000:1000 "$M"
ls "$M/WeVisOne-VL-4B" "$M/Index-Translate-2B"
```

확인: 폴더 구조가 아래와 같다(`.cache/`는 받기 도구가 남기는 것이라 있어도 된다).

```
<VG_MODELS_DIR>/
  WeVisOne-VL-4B/       config.json  model.safetensors  mask_decoder.pt  tokenizer.json  processor_config.json …
  Index-Translate-2B/   config.json  model.safetensors  tokenizer.json  vocab.json  merges.txt …
```

---

## 4. docker/.env

`docker/.env`는 `docker/compose.yaml` 안의 `${}` 치환에만 쓰이고 저장소에 넣지 않는다. 컨테이너에는 compose의 `environment:`에 적은 값만 간다.

```bash
cp -n docker/.env.example docker/.env
```

고칠 값:

| 값 | 기본 | 바꿀 때 |
| --- | --- | --- |
| `VISUALGROUNDING_PUBLIC_URL` | `http://localhost:8000` | **다른 PC에서 쓰면 꼭 바꾼다.** 사용자 PC에서 닿는 `http://<서버 주소>:<VG_PORT>`(예: `http://192.0.2.10:8000`). 화면의 MCP 주소, MCP의 업로드 명령과 파일 링크가 이 값으로 만들어진다 |
| `VG_PORT` | 8000 | 서버에서 이미 쓰는 포트면 바꾼다(`ss -ltnp \| grep ':8000 '`) |
| `VG_GPU` | 0 | 쓸 GPU 번호(`nvidia-smi`의 번호) |
| `VG_DATA_DIR` / `VG_MODELS_DIR` | `/data/visualgrounding` / `…/models` | 2·3장에서 다른 곳에 두었으면 |
| `VG_IMAGE_URL_ALLOWED_NETS` | 비어 있음(꺼짐) | 10장 |

나머지 값(출력 토큰 상한, 이미지 크기 상한, 보관 시간, 대기 상한, 제한 시간)의 뜻은 `docker/.env.example`의 주석에 있다.

확인:

```bash
docker compose -f docker/compose.yaml config | grep -E 'published|device_ids|VISUALGROUNDING_PUBLIC_URL|source: /'
```

---

## 5. 빌드

설정·코드·화면은 이미지에 들어간다. 코드를 받은 뒤에는 다시 빌드한다(`git pull`만으로는 바뀌지 않는다).

```bash
docker compose -f docker/compose.yaml build grounder app
docker image ls 'visual-grounding-studio-*'
```

빌드 때 외부에서 받는 것:

- Docker Hub: `nvidia/cuda:13.0.3-runtime-ubuntu24.04`, `astral/uv:0.12.23`, `node:24.16.0-slim`(그리고 11장의 `nginx:1.31.6-alpine`)
- GitHub: 모델 서버 이미지가 [Tencent/WeVisOne-VL](https://github.com/Tencent/WeVisOne-VL)을 고정 커밋 `9a6bcd85404505df0d05cfb5d97512ccacf35dee`로 받아 설치한다. `uv`가 Python 3.13도 GitHub에서 받는다
- PyPI: 파이썬 패키지(torch 2.11.0 CUDA 13.0 빌드 포함)
- npm 레지스트리: 화면 빌드 패키지

확인: 오류 없이 끝나고 이미지 둘(`visual-grounding-studio-app` 약 504MB, `visual-grounding-studio-grounder` 약 8.15GB)이 보인다. 처음 빌드는 약 3분 걸렸다(네트워크에 따라 다름).

---

## 6. 실행과 /health

```bash
docker compose -f docker/compose.yaml up -d grounder app
for i in $(seq 1 60); do r=$(curl -s -w ' %{http_code}' localhost:8000/health); echo "$i $r"; [ "${r##* }" = 200 ] && break; sleep 5; done
```

`VG_PORT`를 바꿨으면 `8000` 대신 그 값을 쓴다.

확인: 처음 몇 줄은 app이 아직 받지 않아 ` 000`이거나 503(`"model":"loading"`)이다. 마지막 줄이 `{"status":"ok","model":"loaded","queue_length":0} 200`. RTX 3090에서는 약 20초 걸렸다. `nvidia-smi`에서 `VG_GPU`의 GPU만 메모리가 찬다.

503이 계속되면 `docker compose -f docker/compose.yaml logs grounder | tail -40`을 본다(가중치 폴더 이름, 소유자, GPU).

---

## 7. 화면

브라우저로 `VISUALGROUNDING_PUBLIC_URL`(예: `http://192.0.2.10:8000/`)을 연다. 결과 칸의 예시 카드를 누르고 "찾기"를 누른다.

확인: 상태 배지가 "모델 준비됨", 결과 칸에 박스나 마스크가 그려지고 정보 칸에 처리 시간이 나온다.

---

## 8. Claude Code에 붙이기(MCP)

Claude Code가 도는 PC에서:

```bash
claude mcp add --transport http --scope user visualgrounding http://192.0.2.10:8000/mcp
claude mcp list
```

확인: `visualgrounding`이 Connected. 쓰는 법은 [`docs/MCP.md`](docs/MCP.md).

---

## 9. 멈추기

```bash
docker compose -f docker/compose.yaml stop grounder app
```

모델 서버는 재부팅 뒤 자동으로 올라오지 않는다(`restart: "no"`). GPU가 비어 있을 때 6장 명령으로 올린다. app은 재부팅 뒤 올라온다.

---

## 10. 보안

- **인증이 없다.** 화면, API(`/api/v1`), MCP(`/mcp`)가 포트 하나로 열리고 누구나 부를 수 있다. 신뢰할 수 있는 네트워크에서만 열거나, 앞에 인증하는 리버스 프록시를 둔다. 프록시가 MCP 요청도 받게 하려면 Claude Code가 그 인증을 통과할 수 있어야 한다.
- **올린 이미지와 결과 파일**은 `VG_FILE_TTL`(기본 1시간) 뒤 지운다. 그전에는 파일 주소를 아는 사람이 받을 수 있다.
- **이미지 주소 입력(`image_url`)은 기본으로 꺼져 있다.** 켜면 서버가 사용자를 대신해 그 주소에 접속한다. 내부망의 다른 서버에 접속하는 통로가 될 수 있으므로(SSRF), 이미지를 둔 서버가 있는 네트워크만 좁게 적는다.

  ```bash
  # docker/.env
  VG_IMAGE_URL_ALLOWED_NETS=192.0.2.0/24
  ```

  적은 네트워크 안이어도 루프백, 링크 로컬, 서버 자기 주소는 받지 않는다. 호스트 이름은 해석한 주소로 검사하고 그 주소로 접속하며, 리다이렉트는 따라가지 않는다. 바꾼 뒤 `docker compose -f docker/compose.yaml up -d app`으로 app을 다시 만든다.

---

## 11. 리버스 프록시 아래에 둘 때

화면은 경로 접두어 아래(예: `https://example.org/visualgrounding/`)에서도 동작한다. 프록시가 접두어를 떼고 `X-Forwarded-Prefix: /visualgrounding` 헤더를 붙여 app 포트로 넘기면, 화면이 만드는 주소(정적 자원, API, 파일 링크)에 접두어가 붙는다. `/health`는 리다이렉트 없이 200을 받아야 상태 확인에 쓸 수 있다.

시험용 프록시(nginx, `deploy/proxy-mock.conf`)로 확인한다.

```bash
docker compose -f docker/compose.yaml --profile mock up -d proxy-mock
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/visualgrounding/
curl -s localhost:8080/visualgrounding/health
```

확인: `200`과 `/health` 응답. 브라우저로 `http://<서버 주소>:8080/visualgrounding/`(끝의 `/`를 붙인다)를 열어 예시 1건이 되는지 본다. 포트는 `VG_PROXY_PORT`로 바꾼다. 멈출 때는 `docker compose -f docker/compose.yaml --profile mock stop proxy-mock`.

MCP와 업로드 `curl`은 `VISUALGROUNDING_PUBLIC_URL`로 가므로, 프록시를 거치게 하려면 그 값을 프록시 주소로 바꾼다.

---

## 확인 못 한 것

- 빈 서버에서 이 문서를 처음부터 끝까지 그대로 따라 해 보지는 않았다. 각 단계는 RTX 3090 서버와 GPU 없는 개발 PC에서 나눠 확인했다.
- RTX 3090이 아닌 GPU에서의 메모리와 처리 시간, 24GB보다 작은 GPU에서 사람이 많은 매팅이 되는지.
- 외부 접속이 막힌 서버(내부 프록시나 미러를 거쳐야 하는 망)에서의 빌드.
- 1000번 사용자가 서버에 없을 때 `chown 1000:1000`만으로 두 컨테이너가 파일을 쓰고 읽는지.
