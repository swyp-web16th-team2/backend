import type {
  KakaoCategoryGroupCode,
  KakaoCategoryPlace,
  NearbyCategory,
  NearbyItemCategory,
  NearbyPlaceItem,
} from './place.entity.js';

/** 주변 추천 반경. 명세의 '도보 10분 이내(약 700~800m)'에 맞춘다. */
export const NEARBY_RADIUS_M = 800;

// 직선거리를 실제 걷는 거리로 보정하는 계수와 분당 보행 거리.
const WALK_DETOUR_FACTOR = 1.3;
const WALK_METERS_PER_MINUTE = 67;

const KAKAO_CODES_BY_CATEGORY: Record<
  NearbyItemCategory,
  KakaoCategoryGroupCode[]
> = {
  FOOD: ['FD6'],
  CAFE: ['CE7'],
  PLAY: ['AT4', 'CT1'],
};

const CATEGORY_BY_KAKAO_CODE: Record<
  KakaoCategoryGroupCode,
  NearbyItemCategory
> = {
  FD6: 'FOOD',
  CE7: 'CAFE',
  AT4: 'PLAY',
  CT1: 'PLAY',
};

/** 우리 카테고리를 카카오 카테고리 그룹 코드 목록으로 바꾼다. ALL이면 4개 전부. */
export function kakaoCodesFor(
  category: NearbyCategory,
): KakaoCategoryGroupCode[] {
  if (category === 'ALL') {
    return [
      ...KAKAO_CODES_BY_CATEGORY.FOOD,
      ...KAKAO_CODES_BY_CATEGORY.CAFE,
      ...KAKAO_CODES_BY_CATEGORY.PLAY,
    ];
  }
  return KAKAO_CODES_BY_CATEGORY[category];
}

/** 직선거리 × 1.3 ÷ 분당 67m를 올림한 도보 시간(분). 최소 1분. */
export function computeWalkMinutes(distanceM: number): number {
  return Math.max(
    1,
    Math.ceil((distanceM * WALK_DETOUR_FACTOR) / WALK_METERS_PER_MINUTE),
  );
}

/**
 * 카테고리별 검색 결과를 합쳐 같은 장소는 한 번만 남기고 가까운 순으로 정렬한다.
 * 거리가 같으면 이름순으로 정렬해 순서가 매번 같게 한다.
 */
export function mergeNearbyPlaces(
  places: KakaoCategoryPlace[],
): NearbyPlaceItem[] {
  const byId = new Map<string, KakaoCategoryPlace>();
  for (const place of places) {
    const existing = byId.get(place.externalPlaceId);
    if (!existing || place.distanceM < existing.distanceM) {
      byId.set(place.externalPlaceId, place);
    }
  }

  return [...byId.values()]
    .sort(
      (a, b) => a.distanceM - b.distanceM || a.name.localeCompare(b.name, 'ko'),
    )
    .map((place) => ({
      externalPlaceId: place.externalPlaceId,
      name: place.name,
      category: CATEGORY_BY_KAKAO_CODE[place.categoryGroupCode],
      categoryDetail: place.categoryDetail,
      address: place.address,
      phone: place.phone,
      latitude: place.latitude,
      longitude: place.longitude,
      distanceM: place.distanceM,
      walkMinutes: computeWalkMinutes(place.distanceM),
      kakaoPlaceUrl: place.kakaoPlaceUrl,
    }));
}
