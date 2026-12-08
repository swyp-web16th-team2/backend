import { describe, expect, it } from 'vitest';
import {
  computeWalkMinutes,
  kakaoCodesFor,
  mergeNearbyPlaces,
} from './place-nearby.js';
import type { KakaoCategoryPlace } from './place.entity.js';

function place(
  overrides: Partial<KakaoCategoryPlace> & {
    externalPlaceId: string;
    distanceM: number;
  },
): KakaoCategoryPlace {
  return {
    name: `장소-${overrides.externalPlaceId}`,
    categoryGroupCode: 'FD6',
    categoryDetail: '한식',
    address: '서울 성동구 뚝섬로 273',
    phone: null,
    latitude: 37.5444,
    longitude: 127.0374,
    kakaoPlaceUrl: null,
    ...overrides,
  };
}

describe('kakaoCodesFor', () => {
  it.each([
    ['ALL', ['FD6', 'CE7', 'AT4', 'CT1']],
    ['FOOD', ['FD6']],
    ['CAFE', ['CE7']],
    ['PLAY', ['AT4', 'CT1']],
  ] as const)('%s는 %j 카테고리를 조회한다', (category, expected) => {
    expect(kakaoCodesFor(category)).toEqual(expected);
  });
});

describe('computeWalkMinutes', () => {
  it.each([
    [0, 1],
    [30, 1],
    [52, 2],
    [67, 2],
    [800, 16],
  ])('직선 %dm는 도보 %d분', (distanceM, expected) => {
    expect(computeWalkMinutes(distanceM)).toBe(expected);
  });
});

describe('mergeNearbyPlaces', () => {
  it('여러 카테고리 결과를 가까운 순으로 합치고 우리 카테고리로 바꾼다', () => {
    const merged = mergeNearbyPlaces([
      place({
        externalPlaceId: 'food',
        distanceM: 300,
        categoryGroupCode: 'FD6',
      }),
      place({
        externalPlaceId: 'cafe',
        distanceM: 50,
        categoryGroupCode: 'CE7',
      }),
      place({
        externalPlaceId: 'park',
        distanceM: 120,
        categoryGroupCode: 'AT4',
      }),
      place({
        externalPlaceId: 'museum',
        distanceM: 700,
        categoryGroupCode: 'CT1',
      }),
    ]);

    expect(merged.map((item) => [item.externalPlaceId, item.category])).toEqual(
      [
        ['cafe', 'CAFE'],
        ['park', 'PLAY'],
        ['food', 'FOOD'],
        ['museum', 'PLAY'],
      ],
    );
    expect(merged[0].walkMinutes).toBe(1);
  });

  it('같은 장소가 두 카테고리에 있으면 한 번만 남긴다', () => {
    const merged = mergeNearbyPlaces([
      place({
        externalPlaceId: 'same',
        distanceM: 100,
        categoryGroupCode: 'AT4',
      }),
      place({
        externalPlaceId: 'same',
        distanceM: 100,
        categoryGroupCode: 'CT1',
      }),
    ]);

    expect(merged).toHaveLength(1);
  });

  it('거리가 같으면 이름순으로 정렬한다', () => {
    const merged = mergeNearbyPlaces([
      place({ externalPlaceId: 'b', name: '나무카페', distanceM: 100 }),
      place({ externalPlaceId: 'a', name: '가람식당', distanceM: 100 }),
    ]);

    expect(merged.map((item) => item.name)).toEqual(['가람식당', '나무카페']);
  });
});
