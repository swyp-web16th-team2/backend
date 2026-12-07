import { ApiProperty } from '@nestjs/swagger';

export class SpaceShareResponseDto {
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
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:00:00.000Z',
    description:
      '모임장 최초 초대 링크 공유 시각 (ISO 8601 UTC). 모임장이 아직 공유하지 않았거나 모임원이 먼저 호출한 경우 `null`',
  })
  sharedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-09T06:00:00.000Z',
    description:
      '`sharedAt + 48시간`으로 계산된 자동 투표 전환 예정 시각 (서버 계산 값, ISO 8601 UTC, `sharedAt`이 `null`이면 `null`)',
  })
  votingAutoStartAt!: string | null;
}
