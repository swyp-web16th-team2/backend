import { ApiProperty } from '@nestjs/swagger';

export class KakaoShareWebhookResponseDto {
  @ApiProperty({
    example: false,
    description:
      '동일 `X-Kakao-Resource-ID` 재전송 여부 (`true`이면 이미 처리된 콜백으로 중복 처리됨)',
  })
  duplicate!: boolean;

  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '최신 모임 ID (중복 재전송(`duplicate: true`) 시 `null`)',
  })
  meetingId!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:00:00.000Z',
    description:
      '모임장 최초 공유 시각 (ISO 8601 UTC, 중복 재전송 또는 미기록 시 `null`)',
  })
  sharedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-09T06:00:00.000Z',
    description:
      '`sharedAt + 48시간`으로 계산된 자동 투표 전환 예정 시각 (서버 계산 값, 중복 재전송 또는 `sharedAt` 미기록 시 `null`)',
  })
  votingAutoStartAt!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'DirectChat',
    description: '카카오톡 공유 채팅방 유형 (`CHAT_TYPE`, 미전달 시 `null`)',
  })
  chatType!: string | null;
}
