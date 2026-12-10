# MCP 사용 안내

Claude Code에 visual-grounding-studio를 연결해, 대화로 이미지 속 대상을 찾는 방법을 설명합니다.

- 1–3절: Claude Code에 연결해 쓰는 사람. 연결하는 명령, 어떻게 요청하는지, 알아 둘 것.
- 4–6절: 도구를 고치거나 직접 부르는 개발자. 도구 인자·응답, 실패 응답, 설명을 바꿀 때.

아래 `<서버>`는 설치한 서버의 주소와 포트입니다(`docker/.env`의 `VISUALGROUNDING_PUBLIC_URL`, 예: `http://192.0.2.10:8000`). 설치 방법은 [`../INSTALL.md`](../INSTALL.md)에 있습니다.

---

## 1. 연결하기

한 번만 하면 됩니다. Claude Code 터미널에서 다음을 실행합니다.

```bash
claude mcp add --transport http --scope user visualgrounding <서버>/mcp
claude mcp list
```

- 명령의 `visualgrounding`은 Claude Code에 등록하는 이름입니다. 이 저장소(visual-grounding-studio)가 제공하는 MCP 서버를 가리킵니다.
- `claude mcp list`에서 `visualgrounding`이 Connected인지 확인합니다. Claude Code 안에서는 `/mcp`로 확인합니다.
- `--scope user`로 등록하면 어느 폴더에서 연 세션에서도 보입니다. 기본(local) 범위는 명령을 실행한 폴더에서 연 세션에서만 보입니다.
- 도구 설명이 바뀌면, 이미 연결된 Claude Code는 다시 연결해야 새 설명을 읽습니다(`claude mcp remove visualgrounding` 뒤 위 명령).
- MCP에는 인증 기능이 없습니다. 신뢰할 수 있는 네트워크에서만 열거나, 앞단에 인증을 거치는 프록시를 둡니다([`../README.md`](../README.md#보안)의 "보안" 절).
- Claude Code가 도는 PC에서 `<서버>`의 포트에 접속할 수 있어야 합니다. 이미지 업로드(`curl`)도 같은 주소로 갑니다.

---

## 2. 어떻게 요청하나

도구 이름을 말하지 않아도 됩니다. 이미지 경로와 하려는 일을 적고, 결과 파일을 받을 때는 저장할 폴더도 적습니다.

- "~/photos/desk.jpg에서 공구를 모두 찾아 위치를 알려 줘"
- "~/photos/parking.jpg에 자동차가 몇 대 있는지 세어 줘"
- "~/photos/plant.jpg에서 화분을 오려 줘. 결과는 ~/vg_out에 저장해"

Claude Code가 먼저 이미지를 서버에 올리고(`curl`, 3절) 도구 `ground`를 부릅니다. 원하는 작업이 있으면 "모두 찾아", "점으로", "개수를" 같은 말을 넣습니다. 위치를 물었는데 다른 작업(예: 하나만 찾는 `refer`, 개수 `count`)을 고를 때가 있습니다.

---

## 3. 알아 둘 것

- **서버는 내 PC의 파일을 읽지 못합니다.** Claude Code가 먼저 `curl -F file=@<경로> <서버>/api/v1/images`로 올려 `image_id`를 받은 뒤 도구를 부릅니다. `image_id`는 1시간 동안 쓸 수 있습니다.
- **이미지 주소 입력(`image_url`)은 기본으로 꺼져 있습니다.** 서버 관리자가 허용할 네트워크를 정해야 켜집니다([`../INSTALL.md`](../INSTALL.md#10-보안) 10절).
- **업로드는 승인을 묻습니다.** 업로드 `curl`은 실행 전에 승인을 묻습니다. 이미지를 이 서버로 보내도 될 때 승인합니다.
- **경로는 글자로 적습니다.** 이미지 파일을 Claude Code 입력 칸에 끌어다 놓거나 이미지를 붙여 넣으면 이미지 첨부로 바뀌어, 파일 경로가 전달되지 않습니다. 서버에 올리려면 경로가 필요합니다.
- **저장 폴더를 적습니다.** 적지 않으면 결과 파일을 입력 사진과 같은 폴더에 저장할 수도 있습니다.
- **결과 파일 링크는 1시간 뒤 사라집니다.** 필요한 파일은 바로 받습니다.
- **박스 결과 그림은 미리보기입니다.** 응답의 그림은 Claude Code 화면에서 보는 미리보기(긴 변 1280px)이고 파일 링크가 없습니다. 파일로 받을 수 있는 것은 `segment`·`matte`의 마스크·오려 낸 이미지뿐입니다. 박스·점 결과를 원본 크기로 그린 PNG가 필요하면 웹 화면의 "결과 PNG 내려받기"를 씁니다.
- **한 번에 하나씩 처리합니다.** 기다리는 요청이 많으면 `BUSY` 오류가 납니다.
- 문장은 한국어나 영어로 씁니다. 단 `ocr`의 찾을 글자는 이미지에 적힌 그대로 씁니다.
- 잘 안 되는 것(작은 대상, 수십 개가 넘는 개수, 도면 기호, 특수 영상, 순서를 지정한 문장, 한글 글자)은 웹 화면의 "한계"와 같습니다.

---

## 4. 도구 ground

도구는 `ground` 하나입니다. 공개 API(`POST /api/v1/ground`)와 같은 `backend/app/services/ground.py`를 부르므로, 필드 규칙·대기 상한·제한 시간·오류 코드가 공개 API와 같습니다. 도구 설명(인자 규칙, 업로드 순서, 좌표 기준)의 원문은 `backend/app/mcp/server.py`의 `DESCRIPTION`입니다.

| 인자 | 뜻 |
| --- | --- |
| `task` | `refer`, `detect`, `point`, `count`, `ocr`, `segment`, `matte`, `similar`, `caption` |
| `image_id` / `image_url` | 둘 중 하나만 줍니다. 올린 이미지 번호, 또는 허용한 네트워크의 http(s) 이미지 주소(기본은 꺼짐) |
| `query` | 찾을 대상을 적은 문장(한국어나 영어). `ocr`은 적힌 그대로 |
| `categories` | `detect`·`point`의 범주 1–20개 |
| `mode` | `count`에서만, `box`(기본)·`point` |
| `reference_boxes` | `similar`의 기준 박스 1–5개, `[x1, y1, x2, y2]` 원본 픽셀 |

`mask_threshold`는 받지 않습니다(`segment`는 0.5). 모르는 인자는 MCP SDK가 무시합니다(공개 API는 같은 경우 400 `UNSUPPORTED_OPTION`).

응답:

- 텍스트: JSON 요약. `status`, `task`, `query`, `image`(크기), `found`, `count`, `caption`, `translation`, `items`(항목별 라벨·박스·점, `mask_urls`), `files`(알파·오려 낸·이진 마스크), `elapsed_ms`, `waited_ms`. 파일 주소는 `VISUALGROUNDING_PUBLIC_URL` 기준의 절대 주소입니다. `prompt_used`는 넣지 않고, `raw_output`은 `status`가 `ok`가 아닐 때만 넣습니다.
- 그림: 결과를 그린 PNG(MCP 이미지 콘텐츠). 긴 변 1280px 이하로 줄였고(좌표는 원본 기준), 항목 번호(결과 순서, 1부터)와 박스·점·반투명 마스크를 그립니다. 글자 라벨은 그리지 않습니다. 찾지 못하면(`found: false`) 그림이 없습니다. 미리보기라 파일 링크는 없습니다(3절).

---

## 5. 실패 응답

오류는 도구 오류 `<code>: <message>`로 옵니다. 코드는 공개 API와 같습니다(`docs/openapi.yaml`의 `Error.code`).

| 코드 | 뜻 |
| --- | --- |
| `INVALID_REQUEST` | 필드 조합 오류(예: `image_id`와 `image_url`을 함께 줌) |
| `IMAGE_NOT_FOUND` | `image_id`가 없거나 1시간이 지남 |
| `IMAGE_URL_FAILED` | `image_url`을 받지 못함(꺼져 있음, 허용한 네트워크 밖, 시간 초과 등) |
| `BUSY` | 기다리는 요청이 상한을 넘음 |
| `MODEL_NOT_READY` | 모델 서버에 접속할 수 없거나 모델을 불러오는 중 |
| `MODEL_ERROR` | 모델 서버 오류(사람이 아주 많은 matte의 GPU 메모리 부족 등) |
| `TIMEOUT` | 요청 제한 시간(기본 180초) 초과 |

`task`·`mode`가 목록에 없는 값이면 SDK가 먼저 걸러 영어 검증 오류가 됩니다.

---

## 6. 도구 설명을 바꿀 때

- 첫 문장에는 언제 쓰는 도구인지를 적습니다. 이 문장이 있어야 도구 이름 없이 요청해도 Claude Code가 `ground`를 고릅니다. 바꾸면 2절의 요청 몇 개로 도구를 고르는지 다시 확인합니다(GPU 없이도 도구를 고르는 단계까지는 확인할 수 있습니다).
- app을 다시 빌드해 시작하고, 사용자는 다시 연결합니다(1절).
- 이 문서의 1–3절과 웹 화면의 접힌 안내 "Claude Code에서 쓰기"(`frontend/src/components/Guide.tsx`)는 같은 내용을 다룹니다. 함께 고칩니다.

---

## 확인하지 못한 것

- 여러 모델과 Claude Code 버전에서 도구 이름 없이 `ground`를 고르는지(한 버전에서만 확인했습니다).
