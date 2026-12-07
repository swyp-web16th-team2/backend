import { ApiProperty } from '@nestjs/swagger';

export class KakaoShareWebhookResponseDto {
  @ApiProperty({
    example: false,
    description: '동일 X-Kakao-Resource-ID 재전송 여부',
  })
  duplicate!: boolean;

  @ApiProperty({ format: 'uuid', description: '모임 공간 ID' })
  spaceId!: string;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '최신 모임 ID (중복 재전송 시 null)',
  })
  meetingId!: string | null;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:00:00.000Z',
    description: '모임장 최초 공유 시각',
  })
  sharedAt!: string | null;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    example: '2026-12-09T06:00:00.000Z',
    description: 'sharedAt 기준 48시간 뒤 자동 투표 전환 예정 시각',
  })
  votingAutoStartAt!: string | null;

  @ApiProperty({
    nullable: true,
    example: 'DirectChat',
    description: '카카오톡 공유 채팅방 유형 (CHAT_TYPE)',
  })
  chatType!: string | null;
}
