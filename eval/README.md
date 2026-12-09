# eval: 떠 있는 서버를 확인하는 도구

GPU 서버에 설치한 서비스가 제대로 도는지 보고, 예시를 돌려 처리 시간을 재는 도구다. 모두 파이썬 표준 라이브러리만 쓰고(`alpha_compare.py`는 Pillow), 개발 PC의 시험(`backend/tests`)과 달리 모델이 필요하다.

| 파일 | 하는 일 |
| --- | --- |
| `smoke.py` | 아홉 작업을 한 번씩 불러 응답을 확인한다 |
| `examples/run.py` | 예시 후보(`examples/candidates.json`)를 올려 MCP 도구 `ground`로 돌리고, 결과 그림·파일과 처리 시간을 남긴다 |
| `examples/alpha_compare.py` | matte 결과의 인스턴스 알파를 합치는 두 방법(최댓값, 1 − ∏(1 − aᵢ))을 나란히 비교한다 |

## smoke.py

WeVisOne-VL 저장소의 데모 이미지(`demo/examples/images/`의 boys, livingroom, dogs, chess, coffee_sign, parasol, seabreeze)를 데이터 폴더의 `smoke/`에 넣고 실행한다.

```bash
python3 eval/smoke.py --base http://localhost:8000          # 공개 API로(호스트에서)
python3 eval/smoke.py --base http://localhost:8000 --wait   # 모델을 다 올릴 때까지 기다린 뒤
docker compose -f docker/compose.yaml exec -T app python - --internal http://grounder:8000 < eval/smoke.py   # 모델 서버 내부 API로
```

- `--only refer,ocr`: 이 사례만
- `--out FILE`: 사례별 응답을 JSON으로

## examples/run.py

`candidates.json`의 사례마다 이미지를 올리고(`/api/v1/images`) MCP 도구 `ground`를 한 번 부른다. 화면 예시를 바꾸거나 처리 시간 표를 다시 잴 때 쓴다.

```bash
python3 -I eval/examples/run.py --stage .                        # 화면 예시(source)를 examples/images/로 복사(저장소 루트에서)
python3 -I eval/examples/run.py --base http://localhost:8000      # 한 번씩
python3 -I eval/examples/run.py --base http://localhost:8000 --repeat 3   # 세 바퀴, times.csv에 중앙값·최댓값
```

- 결과는 `eval/examples/out/`(저장소에 넣지 않음): `summary.csv`, 사례별 `result.json`·`result.png`·분할·매팅 파일, `--repeat`이면 `times.csv`.
- `--only id1,id2`: 이 사례만. `--out DIR`: 결과 폴더.
- 화면의 처리 시간 표는 작업별로 세 바퀴의 중앙값–최댓값을 0.5초 단위로 반올림하고, 둘이 같으면 "약 N초"로 쓴다.

## examples/alpha_compare.py

`run.py`의 matte 결과 폴더(인스턴스 마스크 `mask_*.png`)를 받아 비교 그림과 `overlap.csv`를 만든다. 백엔드 환경에서 돈다.

```bash
uv run --project backend python -I eval/examples/alpha_compare.py eval/examples/out/<id> --out eval/examples/out/alpha
```
