import { z } from 'zod';
import { NEARBY_CATEGORY_VALUES } from '../place.entity.js';

// 서울시 경계를 감싸는 사각형 범위. 지도 탭 데이터(혼잡도·도로통제)와 같은 서울 기준으로 제한한다.
export const SEOUL_BOUNDS = {
  minLatitude: 37.41,
  maxLatitude: 37.72,
  minLongitude: 126.73,
  maxLongitude: 127.27,
} as const;

export const nearbyPlacesQuerySchema = z.object({
  lat: z.coerce
    .number({ error: '위도는 숫자여야 합니다.' })
    .min(SEOUL_BOUNDS.minLatitude, '서울 지역 좌표만 조회할 수 있습니다.')
    .max(SEOUL_BOUNDS.maxLatitude, '서울 지역 좌표만 조회할 수 있습니다.')
    .meta({ description: '기준 위도 (서울 범위)', examples: [37.5444] }),
  lng: z.coerce
    .number({ error: '경도는 숫자여야 합니다.' })
    .min(SEOUL_BOUNDS.minLongitude, '서울 지역 좌표만 조회할 수 있습니다.')
    .max(SEOUL_BOUNDS.maxLongitude, '서울 지역 좌표만 조회할 수 있습니다.')
    .meta({ description: '기준 경도 (서울 범위)', examples: [127.0374] }),
  category: z
    .enum(NEARBY_CATEGORY_VALUES, {
      error: '카테고리는 ALL, FOOD, CAFE, PLAY 중 하나여야 합니다.',
    })
    .default('ALL')
    .meta({
      description:
        '카테고리 (ALL: 전체, FOOD: 식당, CAFE: 카페, PLAY: 놀거리=관광명소+문화시설)',
      examples: ['ALL'],
    }),
});

export type NearbyPlacesQuery = z.infer<typeof nearbyPlacesQuerySchema>;
