import { createHash } from 'node:crypto';
import { z } from 'zod';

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

const tasteCategories: Record<string, RegExp> = {
  맛집: /음식|식당|한식|양식|중식|일식|분식/,
  카페: /카페|커피/,
  술집: /주점|술집|호프|와인/,
  디저트: /디저트|제과|빵|아이스크림/,
  산책: /공원|정원|산책/,
  쇼핑: /쇼핑|백화점|상점/,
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
  const nearby = businesses.filter((place) => distanceKm(midpoint, place) <= 5);
  const scoredTastes = nearby
    .filter((place) => place.id !== midpoint.id)
    .map((place) => {
      const matchedTastes = commonTastes.filter(([taste]) =>
        tasteCategories[taste]?.test(place.category),
      );
      return {
        place,
        matchedTastes: matchedTastes.map(([taste]) => taste),
        tasteScore: matchedTastes.reduce((sum, [, count]) => sum + count, 0),
        distance: distanceKm(midpoint, place),
      };
    })
    .sort(
      (a, b) => a.distance - b.distance || a.place.id.localeCompare(b.place.id),
    );
  // 밀집도는 주변 전체를 세되, 점수를 계산할 대상은 가까운 후보와 취향 후보로 제한한다.
  const shortlist = new Set([
    ...scoredTastes.slice(0, 100),
    ...scoredTastes.filter((item) => item.tasteScore > 0).slice(0, 50),
  ]);
  const ranked = [...shortlist]
    .map((item) => ({
      ...item,
      densityScore: Math.log1p(
        nearby.filter(
          (other) =>
            other.id !== item.place.id && distanceKm(item.place, other) <= 0.5,
        ).length,
      ),
    }))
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
