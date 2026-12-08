import { ApiProperty } from '@nestjs/swagger';

export class PlaceSearchItemDto {
  @ApiProperty({
    example: '26808998',
    description:
      '카카오 장소 고유 ID (`PUT /api/spaces/:roomId/my-input`의 `proposedPlace.externalPlaceId`로 그대로 전달)',
  })
  externalPlaceId!: string;

  @ApiProperty({
    example: '서울숲',
    description: '장소명 (최대 100자)',
  })
  name!: string;

  @ApiProperty({
    example: '서울 성동구 뚝섬로 273',
    description: '도로명 주소 우선, 미제공 시 지번 주소 (최대 255자)',
  })
  address!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '성동구',
    description: '주소에서 추출한 행정구역(구/시·군) 라벨 (없으면 `null`)',
  })
  district!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '관광명소',
    description: '장소 카테고리명 (없으면 `null`, 최대 50자)',
  })
  category!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '서울숲역',
    description:
      '검색 결과 자체가 지하철역(`SW8` 또는 카테고리에 `지하철,전철` 포함)인 경우 추출한 역명 (일반 장소는 `null`, 최대 50자)',
  })
  subwayLine!: string | null;

  @ApiProperty({
    example: 37.5444,
    description: '위도 (`y` 좌표)',
  })
  latitude!: number;

  @ApiProperty({
    example: 127.0374,
    description: '경도 (`x` 좌표)',
  })
  longitude!: number;
}

export class PlaceSearchMetaDto {
  @ApiProperty({
    type: 'integer',
    example: 1,
    description: '현재 페이지 번호 (1부터 시작)',
  })
  page!: number;

  @ApiProperty({
    type: 'integer',
    example: 15,
    description: '요청한 페이지 크기 (1~15)',
  })
  size!: number;

  @ApiProperty({
    type: 'integer',
    example: 25,
    description:
      '카카오 검색 전체 결과 수 (필수 값·좌표 누락 문서는 `items`에서 제외되므로 `items.length`와 다를 수 있음)',
  })
  totalCount!: number;

  @ApiProperty({
    example: false,
    description: '마지막 페이지 여부 (`false`면 다음 `page` 추가 조회 가능)',
  })
  isEnd!: boolean;
}

export class PlaceSearchResponseDto {
  @ApiProperty({
    type: [PlaceSearchItemDto],
    description: '장소 검색 결과 목록',
  })
  items!: PlaceSearchItemDto[];

  @ApiProperty({
    type: PlaceSearchMetaDto,
    description: '페이지네이션 메타 정보',
  })
  meta!: PlaceSearchMetaDto;
}
