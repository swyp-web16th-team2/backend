import { ApiProperty } from '@nestjs/swagger';

const nullableDateTime = (example: string, description: string) =>
  ({
    type: String,
    format: 'date-time',
    nullable: true,
    example,
    description,
  }) as const;

/**
 * 모임 전체 투표 진행·완료 판별 필드 (공유 URL 진입 라우팅용).
 * 로그인 사용자 개인의 투표 여부(`myVoteCompleted`)는 FEAT-008 Vote 모델 구현 시 `GET /api/me`의 `meeting`에 추가될 예정입니다.
 */
export class MeetingVotingStateDto {
  @ApiProperty({
    example: false,
    description:
      '모임 전체 투표 완료 여부 (`status`가 `VOTE_CLOSED` · `CONFIRMED` · `ENDED`이면 `true`). `true`이면 프론트는 모임 홈으로 이동합니다.',
  })
  isVotingCompleted!: boolean;

  @ApiProperty(
    nullableDateTime(
      '2026-12-10T09:00:00.000Z',
      '투표 시작 시각 (ISO 8601 UTC, 시작 전이면 `null`)',
    ),
  )
  votingStartedAt!: string | null;

  @ApiProperty(
    nullableDateTime(
      '2026-12-11T09:00:00.000Z',
      '투표 마감 예정 시각 (ISO 8601 UTC, 미설정 시 `null`)',
    ),
  )
  votingEndsAt!: string | null;

  @ApiProperty(
    nullableDateTime(
      '2026-12-11T09:00:00.000Z',
      '투표 실제 마감 시각 (ISO 8601 UTC, 마감 전이면 `null`)',
    ),
  )
  votingEndedAt!: string | null;

  @ApiProperty(
    nullableDateTime(
      '2026-12-11T10:00:00.000Z',
      '최종 장소 확정 시각 (ISO 8601 UTC, 확정 전이면 `null`)',
    ),
  )
  confirmedAt!: string | null;
}
