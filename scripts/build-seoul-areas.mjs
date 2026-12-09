// 서울시 실시간 도시데이터 혼잡도 제공 장소 목록(코드·이름)과 중심 좌표를 만들어
// src/modules/map/congestion/seoul-areas.data.ts 로 저장하는 일회성 스크립트.
//
// 실행: node scripts/build-seoul-areas.mjs
// 필요: .env의 SEOUL_OPENAPI_KEY(서울 열린데이터광장), KAKAO_REST_API_KEY(카카오 로컬)
//
// 1) POI001~POI150을 차례로 조회해 실제로 있는 장소 코드와 이름을 모은다.
// 2) 장소 이름을 카카오 키워드 검색으로 찾아 첫 결과 좌표를 중심 좌표로 쓴다.
// 3) 결과 파일을 사람이 확인한 뒤 커밋한다. 좌표가 이상한 장소는 파일에서 직접 고친다.
import { writeFileSync } from 'node:fs';

try {
  process.loadEnvFile();
} catch {}

const SEOUL_KEY = process.env.SEOUL_OPENAPI_KEY?.trim();
const KAKAO_KEY = process.env.KAKAO_REST_API_KEY?.trim();
if (!SEOUL_KEY || !KAKAO_KEY) {
  console.error(
    '.env에 SEOUL_OPENAPI_KEY와 KAKAO_REST_API_KEY가 모두 필요합니다.',
  );
  process.exit(1);
}

const MAX_CODE = 150;
const DELAY_MS = 200;
const OUTPUT = 'src/modules/map/congestion/seoul-areas.data.ts';
// 서울 범위 (주변 추천 API와 같은 기준). 밖으로 나온 좌표는 경고한다.
const SEOUL = { minLat: 37.41, maxLat: 37.72, minLng: 126.73, maxLng: 127.27 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchArea(code) {
  const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(SEOUL_KEY)}/json/citydata_ppltn/1/5/${code}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const body = await res.json();
  const row = body?.['SeoulRtd.citydata_ppltn']?.[0];
  if (!row?.AREA_CD || !row?.AREA_NM) return null;
  return { code: row.AREA_CD, name: row.AREA_NM };
}

async function geocode(name) {
  // "광화문·덕수궁"처럼 가운뎃점으로 묶인 이름은 앞부분으로 찾는 게 더 정확하다.
  const queries = [
    name,
    name
      .split('·')[0]
      .replace(/관광특구|일대|거리$/g, '')
      .trim(),
  ];
  for (const query of [...new Set(queries)]) {
    const url = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
    url.searchParams.set('query', query);
    url.searchParams.set('size', '1');
    url.searchParams.set(
      'rect',
      `${SEOUL.minLng},${SEOUL.minLat},${SEOUL.maxLng},${SEOUL.maxLat}`,
    );
    const res = await fetch(url, {
      headers: { Authorization: `KakaoAK ${KAKAO_KEY}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`카카오 검색 실패 HTTP ${res.status}`);
    const doc = (await res.json())?.documents?.[0];
    if (doc) {
      return {
        latitude: Number(Number(doc.y).toFixed(6)),
        longitude: Number(Number(doc.x).toFixed(6)),
        matched: doc.place_name,
      };
    }
    await sleep(DELAY_MS);
  }
  return null;
}

const areas = [];
const warnings = [];
for (let i = 1; i <= MAX_CODE; i += 1) {
  const code = `POI${String(i).padStart(3, '0')}`;
  const area = await fetchArea(code).catch(() => null);
  await sleep(DELAY_MS);
  if (!area) continue;

  const point = await geocode(area.name).catch((error) => {
    warnings.push(`${code} ${area.name}: ${error.message}`);
    return null;
  });
  await sleep(DELAY_MS);
  if (!point) {
    warnings.push(
      `${code} ${area.name}: 좌표를 찾지 못함 (파일에 직접 추가 필요)`,
    );
    continue;
  }
  const inSeoul =
    point.latitude >= SEOUL.minLat &&
    point.latitude <= SEOUL.maxLat &&
    point.longitude >= SEOUL.minLng &&
    point.longitude <= SEOUL.maxLng;
  if (!inSeoul) warnings.push(`${code} ${area.name}: 서울 범위 밖 좌표`);

  areas.push({ ...area, latitude: point.latitude, longitude: point.longitude });
  console.log(
    `${code} ${area.name} -> ${point.matched} (${point.latitude}, ${point.longitude})`,
  );
}

const lines = areas.map(
  (a) =>
    `  { code: '${a.code}', name: '${a.name.replace(/'/g, "\\'")}', latitude: ${a.latitude}, longitude: ${a.longitude} },`,
);
writeFileSync(
  OUTPUT,
  `// 서울시 실시간 도시데이터 혼잡도 제공 장소와 중심 좌표.
// scripts/build-seoul-areas.mjs로 생성(${new Date().toISOString().slice(0, 10)}). 좌표는 장소 이름의 카카오 검색 첫 결과라 대략적인 중심이다.
// 혼잡도를 볼 때 확정 장소와 가장 가까운 장소를 고르는 데만 쓴다.

export interface SeoulAreaSeed {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
}

export const SEOUL_AREAS: readonly SeoulAreaSeed[] = [
${lines.join('\n')}
];
`,
);

console.log(`\n${areas.length}곳 저장 -> ${OUTPUT}`);
if (warnings.length > 0) {
  console.log(`\n확인 필요 ${warnings.length}건:`);
  for (const w of warnings) console.log(`- ${w}`);
}
