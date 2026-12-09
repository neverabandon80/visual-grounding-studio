# 기여 안내

코드를 고치는 사람을 위한 짧은 안내다. 설치는 [`INSTALL.md`](INSTALL.md), MCP 도구는 [`docs/MCP.md`](docs/MCP.md)에 있다.

## 구성

| 위치 | 하는 일 |
| --- | --- |
| `backend/app/` | app 컨테이너(GPU 없음): 화면 정적 파일, `/api/v1`(`api/`), `/mcp`(`mcp/server.py`), `/health`. `services/`에 요청 검사·대기 상한(`ground.py`), 모델 서버 호출(`grounder_client.py`, 모델 서버는 여기로만 부른다), 업로드·`image_url`·보관 시간(`images.py`), MCP 결과 그림(`render.py`) |
| `backend/grounder/` | grounder 컨테이너(GPU 한 장, 내부 전용): WeVisOne-VL 래퍼와 요청 락(`engine.py`), 응답 파싱·좌표·마스크 파일(`outputs.py`), caption 번역(`translate.py`) |
| `backend/tests/` | GPU 없이 도는 시험. 모델 응답은 `fixtures/`의 실제 응답 글자와 가짜 서버로 대신한다 |
| `frontend/` | React + TypeScript + Vite 화면. 빌드 결과가 app 이미지에 들어간다. `src/gallery/`는 예시 이미지와 목록(`list.ts`) |
| `frontend/e2e/` | Playwright 시험. 가짜 모델 서버를 붙인 app(`app_server.py`)과 리버스 프록시 흉내(`proxy-mock.mjs`) |
| `docs/openapi.yaml` | API 정본. 백엔드·화면·MCP가 이 파일을 따른다 |
| `docker/`, `deploy/` | Dockerfile, compose, 시험용 리버스 프록시 설정 |
| `eval/` | 떠 있는 서버를 확인하는 도구([`eval/README.md`](eval/README.md)) |

## 지킬 것

- **API를 바꿀 때는 `docs/openapi.yaml`을 먼저 고친다.** 그다음 `cd frontend && pnpm gen:api`로 `src/api/schema.d.ts`를 다시 만들고 구현한다(`pnpm test`가 둘이 같은지 본다).
- **지원하지 않는 옵션은 무시하지 않고 오류로 답한다**(`UNSUPPORTED_OPTION`).
- **외부 API를 부르지 않는다.** 모델과 추론은 모두 이 서버 안에서 돈다. 실행 중에는 Hugging Face에도 닿지 않는다(`HF_HUB_OFFLINE=1`).
- **외부 코드와 가중치는 고정한다.** WeVisOne-VL 코드는 커밋(`docker/Dockerfile.grounder`), 가중치는 revision(`INSTALL.md` 3장)으로 고정한다. 올릴 때는 두 곳을 함께 고친다.
- **결과 파일은 오래 두지 않는다.** 올린 이미지와 결과 파일은 `VG_FILE_TTL` 뒤 지운다.
- 처리 시간이나 정확도 수치는 직접 잰 것만 쓰고, 잰 조건(GPU 등)을 함께 적는다.
- 화면이 만드는 주소(정적 자원, API, 파일 링크)는 모두 접두어를 붙여 만든다(`src/lib/prefix.ts`의 `withPrefix`). 리버스 프록시 아래에서도 동작해야 한다.
- 커밋 메시지는 영어, 코드 식별자·주석은 영어로 쓴다. 화면 문구와 문서는 한국어다(README.md는 영어).

## 시험

GPU 없이 개발 PC에서 돈다. 파이썬은 [uv](https://docs.astral.sh/uv/)가 관리하고(Python 3.13), 화면은 Node.js 24와 pnpm을 쓴다.

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run pytest -m "not gpu"
cd frontend && pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build
cd frontend && pnpm e2e
```

- `pnpm e2e`는 빌드한 화면을 가짜 모델 서버를 붙인 app으로 띄워, 포트 루트와 리버스 프록시 흉내(`/visualgrounding/` 접두어) 아래에서 같은 시험을 돌린다. 시스템에 설치된 Chrome을 쓴다(`playwright.config.ts`의 `channel: "chrome"`).
- `pytest`의 `gpu` 마커는 모델이 필요한 시험용으로 등록만 해 두었다. 모델이 필요한 확인은 GPU 서버에서 `eval/smoke.py`로 한다.
- 개발 서버: `cd frontend && pnpm dev`(API는 `127.0.0.1:8000`의 app으로 넘긴다).

## 예시 이미지를 더할 때

1. 재배포할 수 있는 이미지만 쓴다(CC0·퍼블릭 도메인이나 출처 표기 조건의 라이선스). 사람 얼굴, 차량 번호판, 회사 로고, 장소를 알 수 있는 것은 피한다.
2. 이미지와 긴 변 320px 썸네일(같은 이름의 `.jpg`)을 `frontend/src/gallery/images/`, `thumbs/`에 둔다. 둘 다 EXIF·XMP·ICC·주석을 지운다.
3. `frontend/src/gallery/list.ts`에 한 줄을 더한다. 처음 화면 카드(`CARDS`)는 서로 다른 작업 3개까지다.
4. `NOTICE`와 두 README의 예시 이미지 표에 출처·라이선스·작가를 적는다.
5. 처리 시간 표(`frontend/src/components/Guide.tsx`의 `TIMES`)는 예시를 바꾸면 다시 잰다(`eval/examples/run.py --repeat 3`).

## 보안 문제

인증이 없는 서비스라는 점(README "Security")을 빼고 보안 문제를 찾으면, 공개 이슈 대신 GitHub의 비공개 보안 알림(Security → Report a vulnerability)으로 알려 주세요.
