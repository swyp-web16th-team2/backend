import { ApiProperty } from '@nestjs/swagger';

export class HistoryConfirmedPlaceDto {
  @ApiProperty({
    example: '서울숲',
    description: '최종 확정된 모임 장소명',
  })
  name!: string;

  @ApiProperty({
    example: '서울 성동구 뚝섬로 273',
    description: '최종 확정된 모임 장소 주소',
  })
  address!: string;

  @ApiProperty({
    example: 37.5444,
    description: '확정 장소 위도',
  })
  latitude!: number;

  @ApiProperty({
    example: 127.0374,
    description: '확정 장소 경도',
  })
  longitude!: number;
}

export class SpaceHistoryItemDto {
  @ApiProperty({
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '종료된 모임 회차 ID (UUID)',
  })
  meetingId!: string;

  @ApiProperty({
    example: '돼지꿀꿀모여라',
    description: '종료된 모임 이름',
  })
  name!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-11-20T09:00:00.000Z',
    description: '모임 약속 일시 (ISO 8601 UTC)',
  })
  scheduledAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-11-21T00:00:00.000Z',
    description: '모임 종료 시각 (ISO 8601 UTC, 미기록 시 `null`)',
  })
  endedAt!: string | null;

  @ApiProperty({
    example: 3,
    description: '모임장이 설정했던 목표 예상 인원',
  })
  expectedMembers!: number;

  @ApiProperty({
    example: 3,
    description: '해당 모임에 실제로 입력을 제출한 참여자 수',
  })
  participantCount!: number;

  @ApiProperty({
    type: HistoryConfirmedPlaceDto,
    description: '최종 확정 장소 정보',
  })
  confirmedPlace!: HistoryConfirmedPlaceDto;
}

export class SpaceHistoryResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    type: [SpaceHistoryItemDto],
    description:
      '최근 1년 이내 종료(`ENDED`)된 모임 이력 목록 (`scheduledAt` 최신순 정렬, 없으면 빈 배열 `[]`)',
  })
  items!: SpaceHistoryItemDto[];
}
