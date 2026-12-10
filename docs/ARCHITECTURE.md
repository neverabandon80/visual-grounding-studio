# 구조

visual-grounding-studio가 요청 하나를 어떻게 처리하는지 코드 기준으로 설명합니다. 설치는 [`../INSTALL.md`](../INSTALL.md), MCP 도구는 [`MCP.md`](MCP.md), API 명세는 [`openapi.yaml`](openapi.yaml)에 있습니다.

## 1. 구성 요소

| 구성 요소 | 하는 일 | 코드 |
| --- | --- | --- |
| app 컨테이너(GPU 없음) | 웹 화면, `/api/v1`, `/mcp`, `/health`. 업로드 검사와 저장, 요청 검사, 대기열, 결과 변환, MCP 미리보기 그림, 오래된 파일 삭제 | `backend/app/` |
| grounder 컨테이너(GPU 한 장, 포트 없음) | WeVisOne-VL-4B와 Index-Translate-2B를 기동할 때 불러와 요청 하나씩 실행, 출력 해석, 마스크 파일 쓰기 | `backend/grounder/` |
| 웹 화면 | 입력을 받아 API를 부르고, 결과 박스·점·마스크를 브라우저에서 그림. "결과 PNG 내려받기"도 브라우저에서 만듦 | `frontend/src/` |
| 데이터 폴더 | `files/`에 올린 이미지와 결과 파일. 두 컨테이너가 같은 폴더를 마운트 | `<데이터 폴더>/files/` |

app은 grounder를 `backend/app/services/grounder_client.py`에서만 부릅니다(`POST /internal/ground`, `GET /internal/health`).

## 2. 요청 하나의 흐름

| 단계 | 하는 일 | 코드 |
| --- | --- | --- |
| 1. 업로드 | 본문이 상한(`VG_MAX_IMAGE_BYTES`, 기본 50MiB)보다 크면 다 읽기 전에 413. 형식은 파일 앞 바이트로 판별(JPEG·PNG·WebP, 이름과 Content-Type은 보지 않음). 머리에서 화소 수(`VG_MAX_IMAGE_PIXELS`)를 보고, 전체를 디코드. 동시에 디코드하는 업로드는 2건까지 | `app/api/images.py`(`UploadLimit`), `app/services/images.py`(`store`, `_decode`) |
| 1-1. 회전과 저장 | EXIF 방향이 2–8이면 회전해 다시 저장(JPEG·WebP 품질 95, EXIF 없이). 아니면 받은 바이트 그대로. 이름 `img_<12자리 16진수>.<확장자>`로 `files/`에 저장하고 `image_id`, 크기, 만료 시각을 돌려줌 | `images.py`(`_decode`, `store`) |
| 1-2. 이미지 주소(선택) | `image_url`은 허용 네트워크가 설정된 경우에만. 이름이 가리키는 모든 주소가 허용 대역 안이어야 하고(루프백·링크 로컬·서버 자신 제외) 검사한 주소로 접속. 리다이렉트를 따라가지 않고 30초(연결 5초) 안에 받아 업로드와 같이 저장 | `images.py`(`_download`, `fetch_url`) |
| 2. 요청 검사 | 작업별 필수·불가 입력, 문장 300자, 범주 1–20개·60자, 기준 박스 1–5개(이미지 안). 맞지 않으면 400 `INVALID_REQUEST`, 모르는 필드는 400 `UNSUPPORTED_OPTION` | `app/services/ground.py`(`GroundRequest`, `check_fields`, `_check_boxes_fit`) |
| 3. 대기열 | 처리 중 + 대기 요청 수가 `VG_MAX_WAITING`(4)을 넘으면 429 `BUSY`. 한 번에 한 요청만 grounder로 보냄(세마포어 1개). 이미지 확인부터 응답까지 `VG_REQUEST_TIMEOUT`(180초), 넘으면 504 `TIMEOUT` | `ground.py`(`ground`, `_turn`, `_call`) |
| 4. 모델 실행 | grounder는 모델이 준비되지 않았으면 503. 이미지 경로를 데이터 폴더 안으로 제한하고, 작업자 스레드 하나에서 실행. 이미지를 열어 EXIF 회전 적용 후 RGB로. 작업을 엔진 작업 이름으로 바꿔 `engine.predict` 한 번(온도 0, `VG_MAX_TOKENS` 4096). 분할·매팅만 마스크 디코더를 돌림 | `grounder/main.py`(`ground`, `run`), `grounder/engine.py`(`engine_args`, `predict`) |
| 4-1. 지시문 | 엔진이 작업별 지시문을 만듦(caption만 이 저장소가 지시문을 넘김). 3절 표 | WeVisOne-VL 패키지(고정 커밋)의 `wevisone_vl/prompts.py`(`build_prompt`) |
| 5. 출력 해석 | 응답 끝 토큰 뒤를 자르고 `<ref>라벨</ref><box|point>…` 블록을 순서대로 읽음. 0–1000 격자 값을 `round(v / 1000 × 크기)`로 픽셀로 바꾸고 [0, 크기]로 자름. 거꾸로 된 박스는 버림. 출력 토큰이 상한에 닿으면 `truncated`, 닫히지 않은 마지막 블록은 버림. 블록이 없으면 `invalid_output`(caption 제외) | `grounder/outputs.py`(`parse_blocks`, `status_of`) |
| 5-1. 라벨과 개수 | ocr·caption은 모델 라벨, similar는 "비슷한 물체", 범주 작업은 블록 수가 범주 수와 같으면 순서대로, 아니면 글자로 맞춤. 문장 작업은 문장을 라벨로. 같은 라벨은 한 항목으로 합침. count는 `Total number: N`이 있으면 그 값, 없으면 박스·점 수 | `outputs.py`(`assign_labels`, `build_items`, `count_of`) |
| 6. 마스크·매트 | 엔진 마스크(대상마다 원본 크기의 확률 지도)를 `files/res_<12자리>/mask_NNN.png`로 저장. segment는 확률 ≥ 0.5(`mask_threshold`)를 255, matte는 확률을 그대로 알파로. 합친 알파 `alpha.png` = 1 − ∏(1 − aᵢ), `cutout.png` = 원본 RGB + 합친 알파 | `outputs.py`(`write_masks`) |
| 6-1. 번역 | caption이면 문장 한 번, 라벨은 번호 목록으로 한 번 Index-Translate-2B에 넣음(탐욕 생성, 반복 벌점 1.05, 출력 상한 min(1024, 입력 토큰 × 3 + 32)). 잘리거나 비거나 번호가 맞지 않으면 문장·라벨 모두 영어로 두고 `translation: failed`. 번역 시간은 `elapsed_ms`에 더함 | `grounder/translate.py`, `main.py`(`translate_caption`) |
| 7. 응답 변환 | app이 grounder 응답에서 공개 필드만 골라 `GroundResult`로. 파일 경로 `files/res_x/alpha.png`를 `/api/v1/files/res_x_alpha.png`로 바꿈. 범주는 쉼표로 이어 `query`에 넣음. 해석할 수 없는 응답은 502 `MODEL_ERROR` | `ground.py`(`_public`, `_item`), `images.py`(`file_url`) |
| 7-1. 그림 | 웹 화면은 브라우저에서 원본 위에 그림. MCP 도구는 원본을 긴 변 1280px 이하로 줄여 번호·박스·점·반투명 마스크를 그린 PNG를 JSON 요약과 함께 줌(글자 라벨은 그리지 않음) | `frontend/src/lib/render.ts`, `app/services/render.py`, `app/mcp/server.py` |
| 7-2. 파일 받기 | `GET /api/v1/files/{id}`는 이름 꼴, `files/` 안, 만료 전인 파일만 줌 | `app/api/files.py`, `images.py`(`result_path`) |

## 3. 작업별 처리

엔진 작업 이름은 `grounder/engine.py`의 `engine_args`, 지시문은 WeVisOne-VL 패키지(고정 커밋)의 `build_prompt`에서 확인했습니다. 출력 꼴은 `backend/tests/fixtures/model_responses.jsonl`의 실제 응답에서 확인했습니다.

| 작업 | 엔진 작업 | 모델에 넣는 것 | 모델 출력 | 후처리 | 결과 |
| --- | --- | --- | --- | --- | --- |
| `refer` | `referring` | `Locate the instances that match the following description: <문장>.` | `<ref>문장</ref><box><x1><y1><x2><y2>,…</box>` | 좌표 변환, 라벨 = 문장 | 박스 |
| `detect` | `detection` | `Locate all the instances that match the following description: <범주1>. <범주2>.` | 범주마다 `<ref>범주</ref><box>…</box>` | 좌표 변환, 블록을 범주에 맞춤(5-1) | 범주별 박스 |
| `point` | `point` | `point to: <범주1>. <범주2>` / 문장이면 `point to: <문장>` | `<ref>…</ref><point><x><y>,…</point>` | 좌표 변환 | 점 |
| `count`(box) | `count_box` | `How many <문장> in the image? Please count them with boxes.` | 박스 목록 | 개수(5-1) | 개수, 박스 |
| `count`(point) | `count_point` | `How many <문장> in the image?` | 점 목록 | 개수(5-1) | 개수, 점 |
| `ocr`(모든 글자) | `ocr` | `detect all the word in the box format` | 단어마다 `<ref>글자</ref><box>…</box>` | 좌표 변환, 라벨 = 읽은 글자 | 글자, 박스 |
| `ocr`(찾기) | `ocr_grounding` | `Locate the following text in the image: <글자>` | `<ref>글자</ref><box>…</box>` | 같음 | 글자, 박스 |
| `similar` | `visual_prompt` | `Locate all similar objects in the image based on the reference boxes: <ref>object 1</ref><box><x1><y1><x2><y2>,…</box>`(기준 박스를 0–1000 격자로, 버림) | `<ref>object 1: …</ref><box>…</box>` | 좌표 변환, 라벨 = "비슷한 물체" | 박스(기준으로 그린 대상도 포함) |
| `caption` | `freeform` | `describe the image with bounding boxes in detail`(이 저장소의 값) | 영어 문장 안에 `<ref>…</ref><box>…</box>` | 태그를 뺀 문장, 번역(6-1) | 한국어 설명, 박스 |
| `segment` | `segmentation` | `Locate the instances that match the following description and provide the alpha mattes: <문장>.` | `<ref>…</ref><box>…<OBJ></box>` + 마스크 | `<OBJ>`가 붙은 박스마다 마스크, 확률 ≥ 0.5 → 255(6) | 박스, 이진 마스크 PNG, 합친 알파, 오려 낸 PNG |
| `matte` | `matting` | `segment`와 같은 지시문 | 같음 | 확률을 알파로, 1 − ∏(1 − aᵢ)(6) | 박스, 알파 매트, 오려 낸 PNG |

`segment`와 `matte`는 지시문과 모델 출력이 같고, 마스크를 0/255로 자르는지(분할) 확률 그대로 쓰는지(매팅)만 다릅니다.

## 4. 동시 처리

- app은 uvicorn 작업자 하나로 돕니다(`--workers`를 주지 않음). 대기 수는 이 프로세스 안의 숫자 하나(`_in_flight`)로 셉니다.
- 모델 서버로는 세마포어 하나로 한 번에 한 요청만 보냅니다. 기다리는 순서는 asyncio 세마포어의 대기 순서(도착 순서)를 따릅니다. 순서 보장은 표준 라이브러리 구현에 기댄 것입니다. (추정)
- 요청이 제한 시간을 넘어 504로 끝나도, 이미 모델 서버로 보낸 호출은 끝날 때까지 차례를 잡고 있습니다. 모델 서버가 처리 중인 일을 취소할 수 없어서, 다음 요청이 그 뒤에 겹쳐 시작하지 않게 하기 위해서입니다.
- grounder도 작업자 스레드 하나(`ThreadPoolExecutor(max_workers=1)`)로 하나씩 처리합니다.
- 업로드 디코드는 동시에 2건까지 합니다(큰 이미지 하나가 RGB로 약 512MiB).
- 실패한 요청은 그 요청만 500 `MODEL_ERROR`로 끝나고, 모델 서버는 GPU 캐시를 비운 뒤 다음 요청을 받습니다(GPU 메모리 부족이면 메시지에 적음).

## 5. 좌표 기준

- 좌표는 모두 **EXIF 회전을 적용한 원본 이미지의 픽셀**입니다. 업로드 때 회전해 저장하므로 저장된 파일의 크기가 곧 좌표 기준이고, grounder도 열 때 회전을 다시 적용합니다(이미 바로 선 이미지라 바뀌지 않음).
- 모델은 좌표를 0–1000 격자로 냅니다. `round(v / 1000 × 너비·높이)`로 바꾸고 이미지 범위로 자릅니다. 기준 박스는 반대로 `int(값 / 크기 × 1000)`으로 격자에 넣습니다.
- 박스는 `[x1, y1, x2, y2]`, 점은 `[x, y]`, 왼쪽 위가 (0, 0)입니다.

## 6. 큰 이미지

- 앱은 이미지를 줄이지 않고 원본 그대로 저장하고 모델 서버에 넘깁니다. 상한은 파일 50MiB, 화소 178,956,970(Pillow의 오류 문턱)입니다.
- WeVisOne-VL 엔진은 이미지를 언어 모델에 넣기 전에 화소 수를 `min_pixels` 16×32×32 ~ `max_pixels` 2025×32×32(약 207만 화소) 범위로 맞추라고 processor에 넘깁니다. 실제 축소 방식(비율 유지, 32의 배수)은 Qwen 계열 processor의 동작으로 추정합니다. (추정) 좌표는 0–1000 격자라 축소와 상관없이 원본 픽셀로 돌아옵니다.
- 마스크 디코더는 이미지를 1024×1024로 바꿔 입력하고, 마스크를 원본 크기로 되돌려 줍니다. 마스크·알파·오려 낸 PNG는 원본 크기로 저장됩니다.
- 작은 대상이 빠지는 한계(화면 "한계")는 이 축소와 관련 있을 것으로 봅니다. (추정)
- MCP 미리보기 그림만 긴 변 1280px 이하로 줄입니다(좌표는 원본 기준).

## 7. 파일 보관

- 올린 이미지(`files/img_….*`)와 결과 폴더(`files/res_…/`)는 만든 시각(mtime)에서 `VG_FILE_TTL`(기본 3600초)이 지나면 만료됩니다.
- 만료된 파일은 조회하면 404(`IMAGE_NOT_FOUND`)이고, app이 60초마다 `files/` 바로 아래의 만료된 항목을 지웁니다. 그래서 실제 삭제는 만료 뒤 1분 안에 일어납니다. `files/` 밖은 건드리지 않습니다.
- 결과 파일 주소는 만료 전까지 주소를 아는 누구나 받을 수 있습니다(인증 없음).

## 8. 상태와 오류

- `GET /health`: grounder의 상태(`loading`, `loaded`, `unavailable`)와 처리 중·대기 수(`queue_length`). `loaded`가 아니면 503.
- grounder는 기동할 때 백그라운드에서 WeVisOne-VL-4B, 이어서 Index-Translate-2B를 같은 GPU에 bf16으로 불러옵니다. 번역 모델까지 시도한 뒤 `loaded`가 됩니다. 번역 모델이 없거나 실패해도 아홉 작업은 돌고, 설명만 영어로 나옵니다.
- 오류 코드: `INVALID_REQUEST`·`UNSUPPORTED_OPTION`(400, 모르는 필드나 값), `IMAGE_NOT_FOUND`(404), `IMAGE_TOO_LARGE`(413), `UNSUPPORTED_MEDIA`(415), `INVALID_IMAGE`·`IMAGE_URL_FAILED`(422), `BUSY`(429), `MODEL_ERROR`(502), `MODEL_NOT_READY`(503), `TIMEOUT`(504).

## 추정으로 둔 것

아래는 코드로 확인하지 못한 것입니다. 위 본문에서는 "(추정)"으로 표시했습니다.

1. 모델 입력 이미지의 축소 방식(비율 유지, 32의 배수): WeVisOne-VL 엔진이 넘기는 `max_pixels` 값만 확인했습니다.
2. 작은 대상이 빠지는 이유가 이 축소라는 설명.
3. 모델이 `count`에서 `Total number: N` 줄을 실제로 쓰는지: 코드는 대비하지만, 저장소의 기록된 응답에는 이 줄이 없습니다.
4. `detect`에서 모델이 범주 순서대로 블록 하나씩 낸다는 전제: 기록된 응답에서 본 것이고, 맞지 않으면 글자로 맞춥니다.
5. 모델 서버 호출이 도착 순서를 지킨다는 것: asyncio 세마포어 구현에 기댑니다.
