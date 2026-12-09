import { ApiProperty } from '@nestjs/swagger';
import {
  NEARBY_CATEGORY_VALUES,
  type NearbyItemCategory,
} from '../place.entity.js';

const ITEM_CATEGORY_VALUES = NEARBY_CATEGORY_VALUES.filter(
  (value) => value !== 'ALL',
);

export class NearbyPlaceItemDto {
  @ApiProperty({ example: '1234567890', description: '카카오 장소 고유 ID' })
  externalPlaceId!: string;

  @ApiProperty({ example: '삐앙 베이커리 카페', description: '장소명' })
  name!: string;

  @ApiProperty({
    enum: ITEM_CATEGORY_VALUES,
    example: 'CAFE',
    description: '카테고리 (FOOD: 식당, CAFE: 카페, PLAY: 관광명소·문화시설)',
  })
  category!: NearbyItemCategory;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '카페',
    description:
      '세부 카테고리 (카카오 분류의 두 번째 단계, 예: 일식, 카페, 공원. 없으면 `null`)',
  })
  categoryDetail!: string | null;

  @ApiProperty({
    example: '서울 성동구 서울숲2길 32-14',
    description: '도로명 주소 우선, 없으면 지번 주소',
  })
  address!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '02-1234-5678',
    description: '전화번호 (카카오에 없으면 `null`)',
  })
  phone!: string | null;

  @ApiProperty({ example: 37.5468, description: '위도' })
  latitude!: number;

  @ApiProperty({ example: 127.0413, description: '경도' })
  longitude!: number;

  @ApiProperty({
    type: 'integer',
    example: 52,
    description: '기준 좌표로부터 직선거리(m)',
  })
  distanceM!: number;

  @ApiProperty({
    type: 'integer',
    example: 2,
    description: '보정 도보 시간(분). 직선거리 × 1.3 ÷ 분당 67m 올림, 최소 1분',
  })
  walkMinutes!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://place.map.kakao.com/1234567890',
    description: '카카오맵 장소 페이지 URL (없으면 `null`)',
  })
  kakaoPlaceUrl!: string | null;
}

export class NearbyPlacesResponseDto {
  @ApiProperty({
    type: 'integer',
    example: 800,
    description: '조회 반경(m)',
  })
  radiusM!: number;

  @ApiProperty({
    type: 'integer',
    example: 42,
    description:
      '반경 안 전체 장소 수 ("총 n곳" 표시용, 카카오 집계 합계). `items`는 카테고리별 가까운 15곳까지만 담기 때문에 이 값보다 적을 수 있음',
  })
  totalCount!: number;

  @ApiProperty({
    type: [NearbyPlaceItemDto],
    description: '가까운 순으로 정렬한 주변 장소 (카테고리별 최대 15곳)',
  })
  items!: NearbyPlaceItemDto[];
}
