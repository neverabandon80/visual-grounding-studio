# visual-grounding-studio

[English](README.md)

이미지 한 장과 문장(한국어·영어)을 주면 대상을 찾고, 세고, 글자를 읽고, 배경을 지워 오려 낸다. 웹 화면과 Claude Code용 MCP 도구로 쓴다. 모델은 GPU 한 장에서 도는 [WeVisOne-VL-4B](https://huggingface.co/tencent/WeVisOne-VL-4B)다.

웹 화면과 안내문은 한국어다.

## 결과 예시

문장 하나를 넣으면 이런 결과가 나온다(RTX 3090 한 장, 웹 화면과 MCP 도구가 그리는 방식으로 그림).

| | |
| --- | --- |
| **대상 찾기** · "가운데 빨간 의자" → 박스 1개<br><img src="docs/images/result_refer.jpg" width="100%" alt="대상 찾기 결과: 가운데 빨간 의자에 박스 하나"> | **점** · "사과" → 점 21개<br><img src="docs/images/result_point.jpg" width="100%" alt="점 결과: 바구니 속 사과마다 점 하나"> |
| **개수** · "전선 위의 새" → 16개(사진 속 새는 17마리, 하나를 놓침)<br><img src="docs/images/result_count.jpg" width="100%" alt="개수 결과: 전선 위 새마다 박스"> | **글자** · 모든 글자 → CAUTION / OVERHEAD / WORK<br><img src="docs/images/result_ocr.jpg" width="100%" alt="글자 결과: 경고 표지 세 줄에 박스"> |
| **매팅** · "고양이" → 오려 낸 PNG(체크무늬 = 투명, 가지가 몸 앞을 지나는 곳은 빔)<br><img src="docs/images/result_matte.jpg" width="100%" alt="매팅 결과: 체크무늬 위에 오려 낸 고양이"> | |

예시는 기능을 보여 주는 것이며 정확도 측정이 아니다. 사진 출처는 [라이선스](#라이선스) 절에 있다.

## 기능

| 작업 | 주는 것 | 받는 것 |
| --- | --- | --- |
| `refer` 대상 찾기 | 문장 | 박스 |
| `detect` 여러 물체 | 범주 1–20개 | 범주별 박스 |
| `point` 점 | 범주 또는 문장 | 점 |
| `count` 개수 | 문장(박스 또는 점 방식) | 개수와 박스·점 |
| `ocr` 글자 | 없음(모든 글자) 또는 찾을 글자 | 글자와 박스 |
| `similar` 비슷한 것 | 예시 박스 1–5개 | 비슷한 물체 박스 |
| `caption` 설명 | 없음 | 한국어 문장([Index-Translate-2B](https://huggingface.co/IndexTeam/Index-Translate-2B)로 번역)과 문장 속 대상 박스 |
| `segment` 분할 | 문장 | 박스와 이진 마스크 |
| `matte` 매팅 | 문장 | 박스, 알파 매트, 오려 낸 PNG |

- 이미지 한 장에 작업 하나를 바로(동기로) 처리한다. RTX 3090 한 장에서 대부분 1.5–3.5초, 설명은 약 12초다.
- 좌표는 EXIF 회전을 적용한 원본 이미지의 픽셀 기준이다. 올린 이미지와 결과 파일은 1시간 뒤 지운다.
- 한국어 질의는 번역하지 않고 그대로 모델에 넣는다.
- 하지 않는 것: 영상 파일, 여러 이미지 일괄 처리, 문서의 표·문단 정리(글자는 읽음), GUI 위치.
- 틀릴 수 있는 것: 작은 대상, 수십 개가 넘는 개수, 도면 기호, 열화상 같은 특수 영상, 순서 지정 질의("왼쪽에서 두 번째"), 이미지 속 한글 글자 읽기(`ocr`).

## 구성

```
브라우저 ------------------------------+
Claude Code (MCP, http://<서버>:8000/mcp) --+--> app  (화면, /api/v1, /mcp, /health. GPU 없음)
                                                   |  대기 상한, 요청 제한 시간
                                                   v
                                              grounder (GPU 한 장의 WeVisOne-VL, 한 번에 한 요청)
                                                   |
                                  결과 파일 <데이터 폴더>/files/ (1시간 뒤 삭제)
```

- 호스트에 여는 포트는 `app` 하나다. `grounder`는 포트를 열지 않는다.
- 이미지를 먼저 올리고(`POST /api/v1/images` → `image_id`), `POST /api/v1/ground`에 그 번호로 작업을 요청한다. API는 [`docs/openapi.yaml`](docs/openapi.yaml).
- 화면은 리버스 프록시의 경로 접두어 아래에서도 동작한다(`X-Forwarded-Prefix`).

## 빠른 시작

NVIDIA GPU가 있는 리눅스 서버(24GB급 권장. RTX 3090에서 로드 직후 약 13GB, 사람이 많은 이미지를 매팅한 뒤 약 21GB), CUDA 13.0을 지원하는 드라이버, Docker와 Compose v2, NVIDIA Container Toolkit, 디스크 약 24GB(가중치 약 15GB, Docker 이미지 약 9GB)가 필요하다. 단계별 확인과 선택 사항은 [`INSTALL.md`](INSTALL.md)에 있다.

```bash
git clone https://github.com/neverabandon80/visual-grounding-studio.git
cd visual-grounding-studio

# 데이터·가중치 폴더(소유자는 컨테이너 사용자 uid 1000)
sudo mkdir -p /data/visualgrounding/models /data/visualgrounding/files
sudo chown -R "$USER" /data/visualgrounding/models
uvx --from huggingface_hub hf download tencent/WeVisOne-VL-4B \
  --revision 6b44a45873b4bbc7dca383922504430dc60eca23 --local-dir /data/visualgrounding/models/WeVisOne-VL-4B
uvx --from huggingface_hub hf download IndexTeam/Index-Translate-2B \
  --revision 9bc08445315723eb9b77d1b93505915eb03c3f01 --local-dir /data/visualgrounding/models/Index-Translate-2B
sudo chown -R 1000:1000 /data/visualgrounding

cp -n docker/.env.example docker/.env
# 이어서 docker/.env의 VISUALGROUNDING_PUBLIC_URL을 http://<서버 주소>:8000으로 바꾼다

docker compose -f docker/compose.yaml build grounder app
docker compose -f docker/compose.yaml up -d grounder app
curl -s localhost:8000/health   # {"status":"ok","model":"loaded",...}가 될 때까지 기다린다
```

브라우저로 `http://<서버 주소>:8000/`을 열고 예시 이미지를 골라 본다. Claude Code에서 쓰려면:

```bash
claude mcp add --transport http --scope user visualgrounding http://<서버 주소>:8000/mcp
```

무엇을 말하면 되는지와 도구가 돌려주는 것은 [`docs/MCP.md`](docs/MCP.md)에 있다.

## 보안

- **인증이 없다.** 화면, API, MCP가 포트에 닿는 누구에게나 열린다. 신뢰할 수 있는 네트워크에서만 쓰거나, 앞에 인증하는 리버스 프록시를 둔다.
- **이미지 주소 입력(`image_url`)은 기본으로 꺼져 있다.** 켜면(`VG_IMAGE_URL_ALLOWED_NETS`) 서버가 사용자를 대신해 그 주소에 접속하므로, 믿을 수 있는 이미지 서버의 네트워크만 적는다(SSRF 위험). 루프백, 링크 로컬, 서버 자기 주소는 늘 거부하고 리다이렉트는 따라가지 않는다. `INSTALL.md` 10장.
- 올린 이미지와 결과 파일은 지워지기 전까지(기본 1시간) 주소를 아는 사람이 받을 수 있다.

## 개발

[`CONTRIBUTING.md`](CONTRIBUTING.md): GPU 없이 도는 시험, 가짜 모델 서버를 붙인 e2e 시험, 디렉터리 구성. 떠 있는 서버를 확인하는 도구는 [`eval/README.md`](eval/README.md).

## 라이선스

- **코드:** Apache License 2.0. [`LICENSE`](LICENSE)와 [`NOTICE`](NOTICE).
- **모델 가중치:** 이 저장소에 들어 있지 않고 직접 받는다. WeVisOne-VL-4B와 Index-Translate-2B는 모델 카드에 Apache-2.0으로 공개되어 있다. 학습 데이터와 사용 조건은 각 모델 카드와 원 저자 문서를 본다. 모델 서버 이미지는 빌드 때 [WeVisOne-VL 코드](https://github.com/Tencent/WeVisOne-VL)(Apache-2.0)를 받아 설치한다.
- **예시 이미지**(`frontend/src/gallery/`): 장마다 따로 정한 라이선스를 따른다.

  | 파일 | 출처 | 라이선스 | 작가 | 고친 것 |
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

  "줄임"은 긴 변 2048px 이하로 줄인 것이다. 모든 이미지는 메타데이터 없이 다시 저장했고, `thumbs/`의 썸네일은 같은 이미지를 너비 320px로 줄인 것이다.

  위 결과 예시 중 개수와 매팅은 갤러리에서 뺀 두 장에 그렸다: [Wikimedia Commons: 5082Flocks of birds sitting on electric wires in the Philippines 01.jpg](https://commons.wikimedia.org/wiki/File:5082Flocks_of_birds_sitting_on_electric_wires_in_the_Philippines_01.jpg)(CC0, JFVelasquez Floro), [Wikimedia Commons: Brown tabby cat 2018 G1.jpg](https://commons.wikimedia.org/wiki/File:Brown_tabby_cat_2018_G1.jpg)(Public domain, George Chernilevsky).

- 글꼴: IBM Plex Sans KR, IBM Plex Mono, SIL Open Font License 1.1([`frontend/public/licenses/`](frontend/public/licenses/)).
