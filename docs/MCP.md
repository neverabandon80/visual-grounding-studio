# MCP 사용 안내

Claude Code에 visual-grounding-studio를 붙여, 대화로 이미지 속 대상을 찾는 방법이다.

- 1–3장: Claude Code에 붙여 쓰는 사람. 붙이는 명령, 무엇을 말하면 되는지, 알아 둘 것.
- 4–6장: 도구를 고치거나 직접 부르는 개발자. 도구 인자·응답, 실패 응답, 설명을 바꿀 때.

아래 `<서버>`는 설치한 서버의 주소와 포트다(`docker/.env`의 `VISUALGROUNDING_PUBLIC_URL`, 예: `http://192.0.2.10:8000`). 설치는 [`../INSTALL.md`](../INSTALL.md).

---

## 1. 붙이기

한 번만 한다. Claude Code 터미널에서:

```bash
claude mcp add --transport http --scope user visualgrounding <서버>/mcp
claude mcp list
```

- `claude mcp list`에서 `visualgrounding`이 Connected인지 본다. Claude Code 안에서는 `/mcp`로 본다.
- `--scope user`라 어느 폴더에서 연 세션에서도 보인다. 기본(local) 범위는 명령을 실행한 폴더에서 연 세션에서만 보인다.
- 도구 설명이 바뀌면 이미 붙어 있는 Claude Code는 다시 붙여야 새 설명을 읽는다(`claude mcp remove visualgrounding` 뒤 위 명령).
- MCP에는 인증이 없다. 신뢰할 수 있는 네트워크에서만 열거나, 앞에 인증 프록시를 둔다([`../README.ko.md`](../README.ko.md) "보안").
- Claude Code가 도는 PC에서 `<서버>`의 포트에 닿아야 한다. 이미지 업로드(`curl`)도 같은 주소로 간다.

---

## 2. 무엇을 말하면 되나

도구 이름을 말하지 않아도 된다. 이미지 경로와 하려는 일을 적고, 파일을 받을 때는 둘 폴더도 적는다.

- "~/photos/desk.jpg에서 공구를 모두 찾아 위치를 알려 줘"
- "~/photos/parking.jpg에 자동차가 몇 대 있는지 세어 줘"
- "~/photos/plant.jpg에서 화분을 오려 줘. 결과는 ~/vg_out에 저장해"

Claude Code가 먼저 이미지를 서버에 올리고(`curl`, 3장) 도구 `ground`를 부른다. 원하는 작업이 있으면 "모두 찾아", "점으로", "개수를" 같은 말을 넣는다. 위치를 물었는데 다른 작업(예: 하나만 찾는 `refer`, 개수 `count`)을 고르는 일이 있다.

---

## 3. 알아 둘 것

- **서버는 내 PC의 파일을 읽지 못한다.** Claude Code가 먼저 `curl -F file=@<경로> <서버>/api/v1/images`로 올려 `image_id`를 받은 뒤 도구를 부른다. `image_id`는 1시간 쓸 수 있다.
- **이미지 주소 입력(`image_url`)은 기본으로 꺼져 있다.** 서버 관리자가 허용할 네트워크를 정해야 켜진다([`../INSTALL.md`](../INSTALL.md) "보안").
- **업로드 승인.** 업로드 `curl`은 승인을 묻는다. 자동 모드(auto mode)에서 막히면, 이 서버로 올리는 것을 승인한다는 취지로 답하면 진행된다.
- **경로는 글자로 적는다.** 이미지 경로를 붙여 넣으면 Claude Code가 이미지 첨부로 바꿔 경로가 전달되지 않는다.
- **저장 폴더를 적는다.** 적지 않으면 결과 파일을 입력 사진과 같은 폴더에 저장할 수 있다.
- **결과 파일 링크는 1시간 뒤 사라진다.** 필요한 파일은 바로 받는다.
- **박스 결과 그림은 미리보기다.** 응답의 그림은 Claude Code 화면에서 보는 미리보기(긴 변 1280px)이고 파일 링크가 없다. 파일로 받을 수 있는 것은 `segment`·`matte`의 마스크·오려 낸 이미지뿐이다. 박스·점 결과를 원본 크기로 그린 PNG가 필요하면 웹 화면의 "결과 PNG 내려받기"를 쓴다.
- **한 번에 하나씩 처리한다.** 기다리는 요청이 많으면 `BUSY` 오류가 난다.
- 질의는 한국어나 영어로 쓴다. 단 `ocr`의 찾을 글자는 이미지에 적힌 그대로 쓴다.
- 잘 안 되는 것(작은 대상, 수십 개가 넘는 개수, 도면 기호, 특수 영상, 순서 지정 질의, 한글 글자)은 웹 화면 "한계"와 같다.

---

## 4. 도구 ground

도구는 `ground` 하나다. 공개 API(`POST /api/v1/ground`)와 같은 `backend/app/services/ground.py`를 불러, 필드 규칙·대기 상한·제한 시간·오류 코드가 공개 API와 같다. 도구 설명(인자 규칙, 업로드 순서, 좌표 기준)의 원문은 `backend/app/mcp/server.py`의 `DESCRIPTION`이다.

| 인자 | 뜻 |
| --- | --- |
| `task` | `refer`, `detect`, `point`, `count`, `ocr`, `segment`, `matte`, `similar`, `caption` |
| `image_id` / `image_url` | 하나만. 올린 이미지 번호, 또는 허용한 네트워크의 http(s) 이미지 주소(기본은 꺼짐) |
| `query` | 찾을 대상(한국어나 영어). `ocr`은 적힌 그대로 |
| `categories` | `detect`·`point`의 범주 1–20개 |
| `mode` | `count`에서만, `box`(기본)·`point` |
| `reference_boxes` | `similar`의 예시 박스 1–5개, `[x1, y1, x2, y2]` 원본 픽셀 |

`mask_threshold`는 받지 않는다(`segment`는 0.5). 모르는 인자는 MCP SDK가 무시한다(공개 API는 같은 경우 400 `UNSUPPORTED_OPTION`).

응답:

- 텍스트: JSON 요약. `status`, `task`, `query`, `image`(크기), `found`, `count`, `caption`, `translation`, `items`(항목별 라벨·박스·점, `mask_urls`), `files`(알파·오려 낸·이진 마스크), `elapsed_ms`, `waited_ms`. 파일 주소는 `VISUALGROUNDING_PUBLIC_URL` 기준 절대 주소다. `prompt_used`는 넣지 않고, `raw_output`은 `status`가 `ok`가 아닐 때만 넣는다.
- 그림: 결과를 그린 PNG(MCP 이미지 콘텐츠). 긴 변 1280px 이하로 줄였고(좌표는 원본 기준), 항목 번호(결과 순서, 1부터)와 박스·점·반투명 마스크를 그린다. 글자 라벨은 그리지 않는다. 찾지 못하면(`found: false`) 그림이 없다. 미리보기라 파일 링크는 없다(3장).

---

## 5. 실패 응답

오류는 도구 오류 `<code>: <message>`다. 코드는 공개 API와 같다(`docs/openapi.yaml`의 `Error.code`).

| 코드 | 뜻 |
| --- | --- |
| `INVALID_REQUEST` | 필드 조합 오류(예: `image_id`와 `image_url`을 함께 줌) |
| `IMAGE_NOT_FOUND` | `image_id`가 없거나 1시간이 지남 |
| `IMAGE_URL_FAILED` | `image_url`을 받지 못함(꺼져 있음, 허용한 네트워크 밖, 시간 초과 등) |
| `BUSY` | 기다리는 요청이 상한을 넘음 |
| `MODEL_NOT_READY` | 모델 서버에 닿지 않거나 모델을 올리는 중 |
| `MODEL_ERROR` | 모델 서버 오류(사람이 아주 많은 matte의 GPU 메모리 부족 등) |
| `TIMEOUT` | 요청 제한 시간(기본 180초) 초과 |

`task`·`mode`가 목록에 없는 값이면 SDK가 먼저 걸러 영어 검증 오류가 된다.

---

## 6. 도구 설명을 바꿀 때

- 첫 문장은 언제 쓰는 도구인지를 말한다. 이 문장이 있어야 도구 이름 없이 요청해도 Claude Code가 `ground`를 고른다. 바꾸면 2장의 요청 몇 개로 도구를 고르는지 다시 본다(GPU 없이도 고르는 것까지는 볼 수 있다).
- app을 다시 빌드해 올리고, 사용자는 다시 붙인다(1장).
- 이 문서 1–3장과 웹 화면 접힌 안내 "Claude Code에서 쓰기"(`frontend/src/components/Guide.tsx`)는 같은 요령을 말한다. 함께 고친다.

---

## 확인 못 한 것

- 여러 모델과 Claude Code 버전에서 도구 이름 없이 `ground`를 고르는지(한 버전에서만 봤다).
