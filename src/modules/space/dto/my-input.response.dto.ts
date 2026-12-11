import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';
import { FIXED_TASTES } from '../space-taste.constants.js';

export class MyInputStartingPointDto {
  @ApiProperty({
    example: '강남역',
    description: '출발 위치 이름/지점명',
  })
  name!: string;

  @ApiProperty({
    example: '서울 강남구 강남대로 396',
    description: '출발 위치 주소',
  })
  address!: string;

  @ApiProperty({
    example: 37.4979,
    description: '출발 위치 위도',
  })
  latitude!: number;

  @ApiProperty({
    example: 127.0276,
    description: '출발 위치 경도',
  })
  longitude!: number;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-07T06:05:00.000Z',
    description: '출발 위치 마지막 저장 시각 (ISO 8601 UTC)',
  })
  completedAt!: string;
}

export class MyInputProposedPlaceDto {
  @ApiProperty({
    format: 'uuid',
    example: '880e8400-e29b-41d4-a716-446655440000',
    description: '생성 또는 연결된 후보 장소 ID (UUID)',
  })
  candidateId!: string;

  @ApiProperty({
    example: '서울숲공원',
    description: '제안 장소 이름',
  })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '공원',
    description: '장소 카테고리 (미입력 시 `null`)',
  })
  category!: string | null;

  @ApiProperty({
    example: '서울 성동구 뚝섬로 273',
    description: '제안 장소 주소',
  })
  address!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '서울숲역',
    description: '인근 지하철역/호선명 (미입력 시 `null`)',
  })
  subwayLine!: string | null;

  @ApiProperty({
    example: 37.5444,
    description: '제안 장소 위도',
  })
  latitude!: number;

  @ApiProperty({
    example: 127.0374,
    description: '제안 장소 경도',
  })
  longitude!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'kakao-123',
    description: '외부 지도 장소 ID (미입력 시 `null`)',
  })
  externalPlaceId!: string | null;
}

export class MeetingInputProgressDto {
  @ApiProperty({
    type: 'integer',
    example: 4,
    description: '모임장이 설정한 목표 예상 인원 (2~8명)',
  })
  expectedMembers!: number;

  @ApiProperty({
    type: 'integer',
    example: 1,
    description:
      '출발지·취향·장소 제안(건너뛰기 포함) 3가지를 모두 완료한 현재 인원 수 (`expectedMembers`를 초과할 수도 있음)',
  })
  completedMembers!: number;
}

export class MyInputResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '최신 모임 회차 ID (UUID)',
  })
  meetingId!: string;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'COLLECTING',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({
    example: true,
    description:
      '현재 사용자의 3가지 입력(출발 위치·취향·장소 제안/건너뛰기) 모두 완료 여부',
  })
  completed!: boolean;

  @ApiProperty({
    nullable: true,
    anyOf: [
      { $ref: getSchemaPath(MyInputStartingPointDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
    description: '저장된 출발 위치 (아직 미입력 시 `null`)',
  })
  startingPoint!: MyInputStartingPointDto | null;

  @ApiProperty({
    type: [String],
    enum: [...FIXED_TASTES],
    example: ['맛집', '카페', '야경'],
    description:
      '선택한 오늘의 취향 목록 (선택 시 1~3개, 최초 미입력 시 빈 배열 `[]` 반환, 저장 시 전달한 순서를 그대로 유지해 반환)',
  })
  tastes!: string[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:05:00.000Z',
    description: '취향 마지막 저장 시각 (미입력 시 `null`)',
  })
  tasteCompletedAt!: string | null;

  @ApiProperty({
    nullable: true,
    anyOf: [
      { $ref: getSchemaPath(MyInputProposedPlaceDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
    description: '저장된 희망 장소 제안 (미입력 또는 건너뛰기 선택 시 `null`)',
  })
  proposedPlace!: MyInputProposedPlaceDto | null;

  @ApiProperty({
    example: false,
    description:
      '희망 장소 제안을 건너뛰기로 저장했는지 여부 (`proposedPlace` 없이 저장하면 `true`, 아직 한 번도 저장하지 않았으면 `false`)',
  })
  placeProposalSkipped!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:05:00.000Z',
    description:
      '희망 장소 제안(또는 건너뛰기) 마지막 완료 시각 (미입력 시 `null`)',
  })
  placeProposalCompletedAt!: string | null;

  @ApiProperty({
    type: MeetingInputProgressDto,
    description: '모임 전체 입력 완료 진행 현황',
  })
  progress!: MeetingInputProgressDto;
}
