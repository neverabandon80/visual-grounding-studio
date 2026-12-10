# visual-grounding-studio

[English](README.en.md)

이미지 한 장과 문장(한국어·영어)을 넣으면 대상의 위치를 찾고, 개수를 세고, 이미지 속 글자를 읽고, 대상을 배경에서 오려 냅니다. 웹 화면에서 바로 쓰거나 Claude Code의 MCP 도구로 쓸 수 있습니다. 모델은 모든 작업을 맡는 [WeVisOne-VL-4B](https://huggingface.co/tencent/WeVisOne-VL-4B)와 설명(caption)을 한국어로 옮기는 [Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B)이며, 둘 다 GPU 한 장에서 실행됩니다.

<img src="docs/images/ui_detect.jpg" width="100%" alt="여러 물체를 실행한 웹 화면: 아침 식사 접시 위 이름 붙은 박스 네 개와 찾은 위치 목록">

웹 화면: 여러 물체 · 바나나, 식빵, 소시지, 컵 → 박스 4개, 2.3초

## 결과 예시

문장 하나를 넣으면 이런 결과가 나옵니다(RTX 3090 한 장에서 실행했고, 그림은 웹 화면과 MCP 도구가 결과를 그리는 방식 그대로입니다).

<table>
  <tr>
    <td valign="top" width="50%"><b>대상 찾기</b> · "가운데 빨간 의자" → 박스 1개<br><img src="docs/images/result_refer.jpg" width="100%" alt="대상 찾기 결과: 가운데 빨간 의자에 박스 하나"></td>
    <td valign="top" width="50%"><b>점</b> · "사과" → 점 21개<br><img src="docs/images/result_point.jpg" width="100%" alt="점 결과: 바구니 속 사과마다 점 하나"></td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>개수</b> · "달걀", 박스 방식 → 6개<br><img src="docs/images/result_count.jpg" width="100%" alt="개수 결과: 달걀판 속 달걀 여섯 개마다 박스"></td>
    <td valign="top" width="50%"><b>글자</b> · 모든 글자 → CAUTION / OVERHEAD / WORK<br><img src="docs/images/result_ocr.jpg" width="100%" alt="글자 결과: 경고 표지 세 줄에 박스"></td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>매팅</b> · "개" → 오려 낸 PNG(체크무늬 = 투명)<br><img src="docs/images/result_matte.jpg" width="100%" alt="매팅 결과: 체크무늬 위에 오려 낸 개"></td>
    <td valign="top" width="50%"><b>분할</b> · "개" → 마스크<br><img src="docs/images/result_segment.jpg" width="100%" alt="분할 결과: 개 위에 덮인 마스크"></td>
  </tr>
</table>

예시는 기능을 보여 주기 위한 것이며 정확도를 잰 결과가 아닙니다. 사진 출처는 [라이선스](#라이선스) 절에 있습니다.

## 기능

| 작업 | 넣는 것 | 받는 것 |
| --- | --- | --- |
| `refer` 대상 찾기 | 문장 | 박스 |
| `detect` 여러 물체 | 범주 1–20개 | 범주별 박스 |
| `point` 점 | 범주 또는 문장 | 점 |
| `count` 개수 | 문장(박스 또는 점 방식) | 개수와 박스·점 |
| `ocr` 글자 | 없음(모든 글자) 또는 찾을 글자 | 글자와 박스 |
| `similar` 비슷한 것 | 기준 박스 1–5개 | 비슷한 물체의 박스 |
| `caption` 설명 | 없음 | 한국어 설명([Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B)로 번역)과 설명에 나온 대상의 박스 |
| `segment` 분할 | 문장 | 박스와 이진 마스크 |
| `matte` 매팅 | 문장 | 박스, 알파 매트, 오려 낸 PNG |

- 이미지 한 장에 작업 하나를 요청하면, 결과가 나올 때까지 기다렸다가 응답으로 받습니다. 처리 시간은 2026년 12월에 RTX 3090 한 장에서 지금과 다른 예시 이미지로 3번씩 잰 값으로, 대부분 1.5–3.5초, 설명은 약 12초였습니다.
- 좌표는 EXIF 회전을 적용한 원본 이미지의 픽셀 기준입니다. 올린 이미지와 결과 파일은 1시간 뒤 삭제됩니다.
- 한국어 문장은 번역하지 않고 그대로 모델에 넣습니다.
- 지원하지 않는 것: 영상 파일, 여러 이미지 일괄 처리, 문서의 표·문단 구조 정리(글자는 읽음), 화면(GUI) 요소의 위치.
- 틀릴 수 있는 것: 작은 대상, 수십 개가 넘는 개수, 도면 기호, 열화상 같은 특수 영상, 순서를 지정한 문장("왼쪽에서 두 번째"), 이미지 속 한글 글자 읽기(`ocr`).

## 구성

```
+-- 브라우저
+-- Claude Code (MCP, http://<서버>:8000/mcp)
|
v
app       화면, /api/v1, /mcp, /health (GPU 없음)
          대기 상한, 요청 제한 시간
|
v
grounder  GPU 한 장, 한 번에 한 요청
          WeVisOne-VL-4B: 모든 작업
          Index-Translate-2B: 설명을 한국어로 번역
|
v
결과 파일  <데이터 폴더>/files/ (1시간 뒤 삭제)
```

- 호스트에 포트를 여는 것은 `app` 하나뿐이고, `grounder`는 포트를 열지 않습니다.
- 이미지를 먼저 올려 번호를 받고(`POST /api/v1/images` → `image_id`), 그 번호로 `POST /api/v1/ground`에 작업을 요청합니다. API 명세는 [`docs/openapi.yaml`](docs/openapi.yaml)에 있습니다.
- 리버스 프록시의 경로 접두어 아래에서도 화면이 동작합니다(`X-Forwarded-Prefix`).

## 처리 흐름

요청 하나는 다음 순서로 처리됩니다.

1. **업로드** (`POST /api/v1/images`): 크기(기본 50MiB), 형식(파일 앞부분으로 JPEG·PNG·WebP 판별), 화소 수 상한을 검사합니다. EXIF 회전을 적용해 바로 선 이미지로 저장하고 `image_id`를 돌려줍니다.
2. **요청 검사** (`POST /api/v1/ground`): 작업별로 필요한 입력과 쓸 수 없는 입력, 길이 상한을 검사합니다. 기준 박스가 이미지 안에 있는지도 확인합니다.
3. **대기열**: 처리 중인 1건 말고도 4건까지 기다릴 수 있고, 그보다 많으면 `BUSY`(429)로 거절합니다. 모델 서버에는 한 번에 한 건씩 차례로 보냅니다. 요청 전체에 180초 제한이 있습니다(넘으면 `TIMEOUT`, 504).
4. **모델 실행** (grounder): 작업마다 정해진 지시문으로 WeVisOne-VL-4B를 한 번 실행합니다(온도 0, 출력 최대 4096토큰).
5. **출력 해석**: 모델이 0–1000 격자로 낸 좌표를 원본 픽셀로 바꾸고, 라벨·개수·상태(`ok`, `truncated`, `invalid_output`)를 정합니다.
6. **후처리**: 분할·매팅은 마스크 디코더가 만든 마스크로 마스크·알파·오려 낸 PNG 파일을 씁니다. 설명은 Index-Translate-2B로 문장과 라벨을 한국어로 옮깁니다.
7. **응답**: 결과 JSON에 파일 주소를 담아 돌려줍니다. 웹 화면은 브라우저에서 결과를 그리고, MCP 도구는 긴 변 1280px 이하의 미리보기 PNG를 함께 줍니다. 올린 이미지와 결과 파일은 1시간 뒤 삭제됩니다.

| 작업 | 모델에 넣는 지시문 | 모델 출력 | 후처리 | 결과 |
| --- | --- | --- | --- | --- |
| `refer` | `Locate the instances that match the following description: <문장>.` | `<ref>…</ref><box>…</box>` | 좌표 변환 | 박스 |
| `detect` | `Locate all the instances that match the following description: <범주1>. <범주2>.` | 범주마다 `<ref>범주</ref><box>…</box>` | 좌표 변환, 출력 블록을 범주에 맞춤 | 범주별 박스 |
| `point` | `point to: <범주1>. <범주2>` 또는 `point to: <문장>` | `<ref>…</ref><point>…</point>` | 좌표 변환 | 점 |
| `count` | 박스: `How many <문장> in the image? Please count them with boxes.` / 점: `How many <문장> in the image?` | 박스 또는 점 | 개수 = `Total number: N`이 있으면 그 값, 없으면 박스·점 수 | 개수와 박스·점 |
| `ocr` | 모든 글자: `detect all the word in the box format` / 찾기: `Locate the following text in the image: <글자>` | `<ref>읽은 글자</ref><box>…</box>` | 좌표 변환 | 글자와 박스 |
| `similar` | `Locate all similar objects in the image based on the reference boxes: <ref>object 1</ref><box>기준 박스(0–1000)</box>` | 박스 | 좌표 변환, 라벨은 "비슷한 물체" | 박스 |
| `caption` | `describe the image with bounding boxes in detail` | 영어 문장 속 `<ref>…</ref><box>…</box>` | 태그를 뺀 문장, 문장·라벨 번역(실패하면 영어 그대로) | 한국어 설명과 박스 |
| `segment` | `Locate the instances that match the following description and provide the alpha mattes: <문장>.` | 박스와 마스크 | 확률 0.5 이상을 255로 | 박스, 이진 마스크 PNG |
| `matte` | `segment`와 같음 | 박스와 마스크 | 확률을 알파로, 여러 대상은 1 − ∏(1 − aᵢ)로 합침, RGBA로 오려 냄 | 박스, 알파, 오려 낸 PNG |

자세한 내용은 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)에 있습니다.

## 빠른 시작

NVIDIA GPU가 있는 리눅스 서버(24GB급 권장. RTX 3090에서 두 모델을 불러온 직후 약 13GB, 사람 13명이 있는 이미지를 매팅한 뒤 약 21GB), CUDA 13.0을 지원하는 드라이버, Docker와 Compose v2, NVIDIA Container Toolkit, 디스크 약 23GB(가중치 약 14.3GB, Docker 이미지 약 8.7GB)가 필요합니다. 단계별 확인 방법과 선택 사항은 [`INSTALL.md`](INSTALL.md)에 있습니다.

```bash
git clone https://github.com/neverabandon80/visual-grounding-studio.git
cd visual-grounding-studio

# 데이터·가중치 폴더(소유자는 컨테이너 사용자 uid 1000)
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
# 그다음 docker/.env의 VISUALGROUNDING_PUBLIC_URL을 http://<서버 주소>:8000으로 바꿉니다

docker compose -f docker/compose.yaml build grounder app
docker compose -f docker/compose.yaml up -d grounder app
# {"status":"ok","model":"loaded",...}가 나올 때까지 기다립니다
curl -s localhost:8000/health
```

브라우저에서 `http://<서버 주소>:8000/`을 열고 예시 이미지를 골라 봅니다.

<img src="docs/images/ui_start.jpg" width="100%" alt="처음 연 웹 화면: 이미지 넣는 곳, 작업 선택, 예시 카드 세 장">

Claude Code에서 쓰려면 다음 명령을 실행합니다.

```bash
claude mcp add --transport http --scope user visualgrounding http://<서버 주소>:8000/mcp
```

Claude Code에 무엇을 요청하면 되는지, 도구가 무엇을 돌려주는지는 [`docs/MCP.md`](docs/MCP.md)에 있습니다.

## 보안

- **인증 기능이 없습니다.** 포트에 접속할 수 있는 사람은 누구나 화면, API, MCP를 쓸 수 있습니다. 신뢰할 수 있는 네트워크에서만 쓰거나, 앞단에 인증을 거치는 리버스 프록시를 두어야 합니다.
- **이미지 주소 입력(`image_url`)은 기본으로 꺼져 있습니다.** 켜면(`VG_IMAGE_URL_ALLOWED_NETS`) 서버가 사용자를 대신해 그 주소에 접속하므로, 믿을 수 있는 이미지 서버의 네트워크만 적어야 합니다(SSRF 위험). 루프백, 링크 로컬, 서버 자신의 주소는 항상 거부하고, 리다이렉트는 따라가지 않습니다. 자세한 내용은 [`INSTALL.md`](INSTALL.md#10-보안) 10절에 있습니다.
- 올린 이미지와 결과 파일은 삭제되기 전까지(기본 1시간) 주소를 아는 사람이면 누구나 받을 수 있습니다.

보안 문제를 발견하면 [`SECURITY.md`](SECURITY.md)의 방법으로 알려 주세요.

## 개발

GPU 없이 도는 테스트, 가짜 모델 서버를 연결한 e2e 테스트, 디렉터리 구성은 [`CONTRIBUTING.md`](CONTRIBUTING.md)에 있습니다. 실행 중인 서버를 확인하는 도구는 [`eval/README.md`](eval/README.md)에 있습니다.

## 라이선스

- **코드:** Apache License 2.0입니다. 전문과 고지는 [`LICENSE`](LICENSE)와 [`NOTICE`](NOTICE)에 있습니다.
- **모델 가중치:** 이 저장소에 들어 있지 않으며 직접 내려받습니다. WeVisOne-VL-4B와 Index-Translate-2B는 모델 카드에 Apache-2.0으로 공개되어 있습니다. 학습 데이터와 사용 조건은 각 모델 카드와 원저자의 문서에서 확인할 수 있습니다. 모델 서버 이미지는 빌드할 때 [WeVisOne-VL 코드](https://github.com/Tencent/WeVisOne-VL)(Apache-2.0)를 받아 설치합니다.
- **예시 이미지**(`frontend/src/gallery/`): 이미지마다 각자의 라이선스를 따릅니다.

  | 파일 | 출처 | 라이선스 | 저작자 | 변경 |
  | --- | --- | --- | --- | --- |
  | `wm_red_chairs.jpg` | [Wikimedia Commons: Red chairs.jpg](https://commons.wikimedia.org/wiki/File:Red_chairs.jpg) | CC0 | www.Pixel.la Free Stock Photos | 줄임 |
  | `wm_apples_basket.jpg` | [Wikimedia Commons: Apples in basket 2018 G1.jpg](https://commons.wikimedia.org/wiki/File:Apples_in_basket_2018_G1.jpg) | Public domain | George Chernilevsky | 줄임 |
  | `wm_eggs.jpg` | [Wikimedia Commons: 6-Pack-Chicken-Eggs.jpg](https://commons.wikimedia.org/wiki/File:6-Pack-Chicken-Eggs.jpg) | Public domain | Evan-Amos | 줄임 |
  | `wm_caution_sign.jpg` | [Wikimedia Commons: Caution Overhead Work sign.jpg](https://commons.wikimedia.org/wiki/File:Caution_Overhead_Work_sign.jpg) | CC0 | The Navigators | 줄임 |
  | `wm_loose_screws.jpg` | [Wikimedia Commons: Vis en vrac.JPG](https://commons.wikimedia.org/wiki/File:Vis_en_vrac.JPG) | Public domain | Medjaï | — |
  | `wp_dog.jpg` | [WordPress Photo Directory: 285665d8f2](https://wordpress.org/photos/photo/285665d8f2/) | CC0 (WordPress Photo Directory) | Yam B Chhetri | 줄임 |
  | `wm_potted_plant.jpg` | [Wikimedia Commons: Potted plant. (Maceta).jpg](https://commons.wikimedia.org/wiki/File:Potted_plant._%28Maceta%29.jpg) | CC0 | Omar García | 잘라 내고 줄임 |
  | `wp_breakfast.jpg` | [WordPress Photo Directory: 5986833fa4](https://wordpress.org/photos/photo/5986833fa4/) | CC0 (WordPress Photo Directory) | Patrick Lumumba | 줄임 |
  | `tless_0090.jpg` | [T-LESS 데이터셋](https://bop.felk.cvut.cz/datasets/) | CC BY 4.0 | T. Hodaň 외 | — |

  "줄임"은 긴 변을 2048px 이하로 줄였다는 뜻입니다. 모든 이미지는 메타데이터 없이 다시 저장했고, `thumbs/`의 썸네일은 같은 이미지를 너비 320px로 줄인 것입니다.

- 글꼴: IBM Plex Sans KR과 IBM Plex Mono이며, SIL Open Font License 1.1을 따릅니다([`frontend/public/licenses/`](frontend/public/licenses/)).
