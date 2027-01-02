import { createHash } from 'node:crypto';
import { z } from 'zod';
import { candidateCategoryGroup } from './space-place-normalize.js';

export const catalogPlaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  address: z.string().min(1),
  category: z.string().min(1),
  subwayLine: z.string().nullable().default(null),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type CatalogPlace = z.output<typeof catalogPlaceSchema>;
export type Coordinates = Pick<CatalogPlace, 'latitude' | 'longitude'>;
export interface RecommendationInput extends Coordinates {
  profileId: string;
  tastes: string[];
}

export interface RecommendationCandidate extends CatalogPlace {
  aiCategory: 'MIDPOINT' | 'COMMON_TASTE' | 'NEARBY';
  aiReason: string;
  aiBasis: 'DISTANCE' | 'TRANSIT_TIME';
}

export interface PreparedRecommendations {
  inputVersion: string;
  candidates: RecommendationCandidate[];
  status: 'READY' | 'PARTIAL' | 'UNAVAILABLE';
}

export function recommendationInputVersion(
  inputs: RecommendationInput[],
): string {
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const haversine =
    Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) *
      Math.cos(radians(b.latitude)) *
      Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

type CandidateWithSubwayLine = Coordinates & { subwayLine: string | null };

const NEARBY_STATION_RADIUS_KM = 1.5;
const MAX_SUBWAY_LINES = 4;
const GTX_A_SEOUL_STATION_NAMES = new Set([
  '서울',
  '서울역',
  '연신내',
  '연신내역',
  '수서',
  '수서역',
]);

export function withGtxASubwayLine(station: CatalogPlace): CatalogPlace {
  // 서울의 GTX-A 영업역은 기존 역사 카탈로그의 환승역 좌표로 표시한다.
  // https://dev2.letskorail.com/images/subway_map.pdf
  if (
    !station.id.startsWith('public-station:') ||
    !GTX_A_SEOUL_STATION_NAMES.has(station.name.trim())
  ) {
    return station;
  }
  return {
    ...station,
    subwayLine: station.subwayLine ? `${station.subwayLine}, GTX-A` : 'GTX-A',
  };
}

function normalizeSubwayLines(value: string | null): string[] {
  return (value ?? '')
    .replace(/수인\s*·\s*분당선/g, '수인분당선')
    .split(/[,/·|]/)
    .map((value) => {
      const line = value.trim().replace(/\s+/g, ' ');
      const numbered = line.match(
        /^(?:(?:서울|수도권)\s*도시철도\s*)?([1-9])\s*호선$/,
      );
      if (numbered) return numbered[1] + '호선';
      if (line === '수도권 경량도시철도 신림선') return '신림선';
      if (line === '인천국제공항선') return '공항철도';
      if (/^(?:수도권\s*)?(?:수인\s*)?분당선$|^수인선$/.test(line))
        return '수인분당선';
      if (/^GTX[ -]?A$/i.test(line)) return 'GTX-A';
      return line.endsWith('역') ? '' : line;
    })
    .filter(Boolean);
}

export function candidateSubwayLines(
  candidate: CandidateWithSubwayLine,
  stations: CandidateWithSubwayLine[] = [],
): string[] {
  const ranked = stations
    .map((station) => ({
      lines: normalizeSubwayLines(station.subwayLine),
      distance: distanceKm(candidate, station),
    }))
    .filter(({ lines }) => lines.length > 0)
    .sort((a, b) => a.distance - b.distance);
  const lines = [
    ...normalizeSubwayLines(candidate.subwayLine),
    ...ranked
      .filter(({ distance }) => distance <= NEARBY_STATION_RADIUS_KM)
      .flatMap(({ lines }) => lines),
  ];
  if (lines.length === 0) return ranked[0]?.lines.slice(0, 1) ?? [];
  return [...new Set(lines)].slice(0, MAX_SUBWAY_LINES);
}

export function recommendationCenter(
  inputs: RecommendationInput[],
): Coordinates {
  return {
    latitude:
      inputs.reduce((sum, input) => sum + input.latitude, 0) / inputs.length,
    longitude:
      inputs.reduce((sum, input) => sum + input.longitude, 0) / inputs.length,
  };
}

export function scoreMidpoints(
  inputs: RecommendationInput[],
  stations: CatalogPlace[],
  businesses: CatalogPlace[],
): CatalogPlace[] {
  const center = recommendationCenter(inputs);
  const nearby = stations.map((place) => ({
    place,
    distance: distanceKm(center, place),
  }));
  const radius =
    [5, 8, 12, 20].find(
      (limit) => nearby.filter(({ distance }) => distance <= limit).length >= 3,
    ) ?? 20;
  const withinRadius = nearby
    .filter(({ distance }) => distance <= radius)
    .map(({ place }) => place);
  const places = withinRadius.length
    ? withinRadius
    : businesses.filter((place) => distanceKm(center, place) <= 20);
  return places
    .map((place) => {
      const distances = inputs.map((input) => distanceKm(input, place));
      return {
        place,
        farthest: Math.max(...distances),
        total: distances.reduce((a, b) => a + b, 0),
      };
    })
    .sort(
      (a, b) =>
        a.farthest - b.farthest ||
        a.total - b.total ||
        a.place.id.localeCompare(b.place.id),
    )
    .slice(0, 3)
    .map(({ place }) => place);
}

const EXCLUDED_FOOD_DRINK_RETAIL = /소매업|할인점/;

const tasteCategories: Record<string, RegExp> = {
  맛집: /음식|식당|한식|한정식|백반|양식|중식|중국집|일식|분식|김밥|만두|고기|구이|찜|치킨|국\/|탕|찌개|피자|국수|칼국수|횟집|해산물|베트남|곱창|전골|족발|보쌈|버거|마라탕|훠궈|토스트|샌드위치|샐러드|냉면|밀면|파스타|스테이크|뷔페|전\/부침개|동남아|패밀리레스토랑|복 요리|돈가스|초밥|덮밥|면 요리|아시안|패스트푸드|도시락/,
  카페: /카페|커피/,
  술집: /주점|술집|호프|와인|생맥주|이자카야|포차|칵테일|막걸리/,
  디저트: /디저트|제과|빵|도넛|떡|한과|아이스크림|빙수/,
  산책: /공원|정원|산책/,
  쇼핑: /쇼핑|백화점|상점|의류 소매업|화장품 소매업|신발 소매업|액세서리\/잡화 소매업|가방 소매업|시계\/귀금속 소매업|기념품점/,
  전시: /전시|미술|박물관/,
  영화: /영화/,
  보드게임: /보드게임/,
  독서: /서점|도서관/,
  액티비티: /스포츠|체육|오락|레저/,
  캠핑: /캠핑/,
  등산: /등산/,
  피크닉: /공원|정원/,
  팝업: /팝업/,
};

const FOOD_DRINK_TASTES = new Set(['맛집', '카페', '술집', '디저트']);

const DENSITY_RADIUS_KM = 0.5;
const DENSITY_LATITUDE_BUCKETS_PER_DEGREE = 200;
const DENSITY_LATITUDE_BUCKET_WIDTH = 1 / DENSITY_LATITUDE_BUCKETS_PER_DEGREE;

function densityLongitudeLimit(latitude: number): number {
  const maxLatitude = Math.min(
    90,
    Math.abs(latitude) + DENSITY_LATITUDE_BUCKET_WIDTH,
  );
  // Haversine 경도 항만으로도 반경을 넘기는 점은 제외할 수 있다.
  return (
    (360 / Math.PI) *
    Math.asin(
      Math.min(
        1,
        Math.sin(DENSITY_RADIUS_KM / (2 * 6371)) /
          Math.cos((maxLatitude * Math.PI) / 180),
      ),
    )
  );
}

interface NearbyScore {
  place: CatalogPlace;
  matchedTastes: string[];
  tasteScore: number;
  distance: number;
}

function keepNearest(items: NearbyScore[], item: NearbyScore, limit: number) {
  const last = items.at(-1);
  if (items.length === limit && last && item.distance > last.distance) return;
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const other = items[middle]!;
    const order =
      item.distance - other.distance ||
      item.place.id.localeCompare(other.place.id);
    if (order < 0) high = middle;
    else low = middle + 1;
  }
  if (low === limit) return;
  items.splice(low, 0, item);
  if (items.length > limit) items.pop();
}

export function rankNearby(
  midpoint: CatalogPlace,
  businesses: CatalogPlace[],
  inputs: RecommendationInput[],
) {
  const counts = new Map<string, number>();
  for (const input of inputs) {
    for (const taste of new Set(input.tastes))
      counts.set(taste, (counts.get(taste) ?? 0) + 1);
  }
  const commonTastes = [...counts].filter(([, count]) => count >= 2);
  // 0.005도 위도 구간은 500m보다 넓으므로 현재 구간과 양옆만 검사하면 된다.
  const latitudeBuckets = new Map<number, CatalogPlace[]>();
  const nearest: NearbyScore[] = [];
  const nearestWithTaste: NearbyScore[] = [];
  const scoresByCategory = new Map<
    string,
    Pick<NearbyScore, 'matchedTastes' | 'tasteScore'> & {
      recommendable: boolean;
    }
  >();
  for (const place of businesses) {
    const distance = distanceKm(midpoint, place);
    if (distance > 5) continue;
    const bucket = Math.floor(
      place.latitude * DENSITY_LATITUDE_BUCKETS_PER_DEGREE,
    );
    const places = latitudeBuckets.get(bucket);
    if (places) places.push(place);
    else latitudeBuckets.set(bucket, [place]);
    if (place.id === midpoint.id) continue;
    let score = scoresByCategory.get(place.category);
    if (!score) {
      const matches = commonTastes.filter(([taste]) => {
        if (
          FOOD_DRINK_TASTES.has(taste) &&
          EXCLUDED_FOOD_DRINK_RETAIL.test(place.category)
        ) {
          return false;
        }
        return tasteCategories[taste]?.test(place.category);
      });
      score = {
        matchedTastes: matches.map(([taste]) => taste),
        tasteScore: matches.reduce((sum, [, count]) => sum + count, 0),
        // 약국·소매점처럼 배지로 분류되지 않는 업종은 공통 취향(쇼핑)에 맞을 때만 추천한다.
        recommendable:
          matches.length > 0 || candidateCategoryGroup(place.category) !== null,
      };
      scoresByCategory.set(place.category, score);
    }
    if (!score.recommendable) continue;
    const item: NearbyScore = {
      place,
      matchedTastes: score.matchedTastes,
      tasteScore: score.tasteScore,
      distance,
    };
    keepNearest(nearest, item, 100);
    if (item.tasteScore > 0) keepNearest(nearestWithTaste, item, 50);
  }
  // 밀집도는 주변 전체를 세되, 점수를 계산할 대상은 가까운 후보와 취향 후보로 제한한다.
  const shortlist = new Set([...nearest, ...nearestWithTaste]);
  const ranked = [...shortlist]
    .map((item) => {
      const bucket = Math.floor(
        item.place.latitude * DENSITY_LATITUDE_BUCKETS_PER_DEGREE,
      );
      const longitudeLimit = densityLongitudeLimit(item.place.latitude);
      let neighbors = 0;
      for (const index of [bucket - 1, bucket, bucket + 1]) {
        for (const other of latitudeBuckets.get(index) ?? []) {
          const longitudeDelta = Math.abs(
            item.place.longitude - other.longitude,
          );
          if (
            other.id !== item.place.id &&
            Math.min(longitudeDelta, 360 - longitudeDelta) <= longitudeLimit &&
            distanceKm(item.place, other) <= DENSITY_RADIUS_KM
          ) {
            neighbors++;
          }
        }
      }
      return { ...item, densityScore: Math.log1p(neighbors) };
    })
    .sort(
      (a, b) =>
        b.densityScore - a.densityScore ||
        a.distance - b.distance ||
        a.place.id.localeCompare(b.place.id),
    );
  return { ranked, commonTastes: commonTastes.map(([taste]) => taste) };
}

export function recommendationLimit(count: number): number {
  return count <= 3 ? 3 : 2;
}
