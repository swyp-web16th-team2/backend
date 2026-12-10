# SPEC-004 장소 추천 운영 데이터

추천 후보는 도시철도 역사와 소상공인 상가 공공데이터로 만듭니다. 카카오 로컬 응답은 이 카탈로그의 입력으로 사용하지 않습니다. 출시 추천 후보는 서울 주소의 역·업소로 제한합니다. 전국 철도역과 서울 상가 CSV를 받아 아래 명령으로 정규화합니다. 모임원 출발지는 기존 입력 범위를 사용합니다.

```sh
python3 scripts/import-recommendation-catalog.py \
  --stations /data/stations.csv \
  --businesses /data/shops-seoul.csv \
  --output /data/recommendation-catalog --sharded --seoul-only
```

배포 환경에서 생성 디렉터리를 읽기 전용으로 마운트하고 `SPACE_RECOMMENDATION_CATALOG_PATH`에 해당 경로를 지정합니다. 상가 데이터는 좌표 블록별로 저장되며 추천에 필요한 파일만 읽습니다. 교체할 카탈로그는 새 디렉터리에 생성합니다. 기존 단일 JSON 형식은 테스트용 소규모 데이터에 사용할 수 있으며 파일당 16 MiB로 제한됩니다. 프로세스가 처음 추천할 때 파일을 읽으므로 카탈로그를 교체한 뒤에는 프로세스를 재시작합니다. 지역별 파일의 기준일과 라이선스는 배포 환경에서 확인합니다.

- `GEMINI_API_KEY`를 설정하면 기본 모델 `gemini-3.5-flash-lite`가 점수와 업종을 바탕으로 후보를 정렬하고 추천 이유를 작성합니다. 모델은 `SPACE_RECOMMENDATION_GEMINI_MODEL`로 바꿀 수 있습니다. 키가 없거나 호출이 실패하면 서버 규칙을 사용합니다.
- 기존 `KAKAO_REST_API_KEY`로 [카카오맵 대중교통 경로 조회](https://developers.kakao.com/docs/ko/kakaomap/rest-api#publictraffic)를 호출해 상위 3개 후보의 예상 시간을 비교합니다. 카카오 응답은 계산에만 사용합니다. 키가 없거나 전원의 경로를 계산할 수 있는 후보가 없으면 직선거리로 계산합니다. 후보 조회 응답의 `aiBasis`로 두 기준을 구분합니다.
- 카탈로그 경로가 비어 있으면 기존 직접 제안 흐름을 사용합니다. 후보가 0개면 입력 수집을 유지합니다.

[도시철도 역사 표준데이터](https://www.data.go.kr/en/data/15013205/standard.do) · [소상공인시장진흥공단 상가정보](https://www.data.go.kr/data/15083033/fileData.do)
