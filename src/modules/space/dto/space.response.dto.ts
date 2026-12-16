import { ApiProperty } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';
import { MeMeetingInputStatusDto } from '../../auth/dto/me.response.dto.js';
import { MeetingVotingStateDto } from '../../auth/dto/meeting-voting-state.dto.js';

export class SpaceMeetingSummaryDto extends MeetingVotingStateDto {
  @ApiProperty({
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '모임 회차 ID (UUID)',
  })
  id!: string;

  @ApiProperty({
    example: '강남번개',
    description: '모임 이름',
  })
  name!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-20T09:00:00.000Z',
    description: '모임 약속 일시 (ISO 8601 UTC)',
  })
  scheduledAt!: string;

  @ApiProperty({
    type: 'integer',
    example: 4,
    description: '모임장이 설정한 목표 예상 인원 (2~8명)',
  })
  expectedMembers!: number;

  @ApiProperty({
    type: 'integer',
    example: 1,
    description: '현재 모임 공간에 가입한 실제 참여자 수 (최대 8명)',
  })
  currentMembers!: number;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'COLLECTING',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  status!: MeetingStatusValue;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-07T06:00:00.000Z',
    description:
      '모임 회차 생성 시각 (ISO 8601 UTC). 취향 수집 대기 화면 타이머 계산의 기준 시각으로 함께 내려갑니다.',
  })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-07T06:00:00.000Z',
    description:
      '모임장이 초대 링크를 처음 공유한 시각 (ISO 8601 UTC, 공유 전이면 `null`)',
  })
  sharedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-09T06:00:00.000Z',
    description:
      '투표 자동 시작 예정 시각 (`sharedAt + 48시간`, ISO 8601 UTC, `sharedAt`이 `null`이면 `null`)',
  })
  votingAutoStartAt!: string | null;
}

export class SpaceHostProfileDto {
  @ApiProperty({
    format: 'uuid',
    example: '770e8400-e29b-41d4-a716-446655440000',
    description: '발급된 세션에 연결된 참여자 프로필 ID (UUID)',
  })
  id!: string;

  @ApiProperty({
    example: '윤하',
    description: '참여자 닉네임',
  })
  nickname!: string;

  @ApiProperty({
    type: String,
    format: 'uri',
    nullable: true,
    example:
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
    description: '프로필 이미지 URL (미설정 시 `null`)',
  })
  photoUrl!: string | null;

  @ApiProperty({
    example: true,
    description:
      '모임장(방장) 여부 (스페이스 생성 시 `true`, 초대 링크 신규 참가 시 `false`, 재입장 시 기존 역할 반환)',
  })
  isHost!: boolean;
}

export class CreateSpaceResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID) — 초대 링크 `:roomId`로 사용',
  })
  spaceId!: string;

  @ApiProperty({
    example: '강남번개',
    description: '모임 공간 이름',
  })
  spaceName!: string;

  @ApiProperty({
    type: SpaceMeetingSummaryDto,
    description: '모임 공간의 최신 모임 회차 요약 정보',
  })
  meeting!: SpaceMeetingSummaryDto;

  @ApiProperty({
    type: SpaceHostProfileDto,
    description: '현재 세션이 발급된 참여자 프로필 정보',
  })
  profile!: SpaceHostProfileDto;
}

export class LoginSpaceMeetingDto extends SpaceMeetingSummaryDto {
  @ApiProperty({
    type: MeMeetingInputStatusDto,
    description:
      '재입장한 사용자의 최신 모임 입력 단계별 완료 상태 (3개 필드 모두 `true`이면 취향 수집 완료)',
  })
  myInput!: MeMeetingInputStatusDto;

  @ApiProperty({
    example: false,
    description: '재입장한 사용자의 최신 모임 후보 투표 제출 완료 여부',
  })
  myVoteCompleted!: boolean;
}

export class LoginSpaceResponseDto extends CreateSpaceResponseDto {
  @ApiProperty({
    type: LoginSpaceMeetingDto,
    description:
      '모임 공간의 최신 모임 회차 요약 정보 및 재입장 사용자의 입력 완료 상태',
  })
  declare meeting: LoginSpaceMeetingDto;
}

export class SpaceInvitationMeetingDto extends SpaceMeetingSummaryDto {
  @ApiProperty({
    example: false,
    description:
      '공간 최대 정원(8명) 도달 여부 (`currentMembers >= 8`). `expectedMembers`와는 무관하며, `true`여도 기존 모임원은 PIN 재입장이 가능합니다.',
  })
  isFull!: boolean;
}

export class SpaceInfoResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    example: '강남번개',
    description: '모임 공간 이름',
  })
  spaceName!: string;

  @ApiProperty({
    example: '윤하',
    description: '모임장(방장) 닉네임',
  })
  hostNickname!: string;

  @ApiProperty({
    type: SpaceInvitationMeetingDto,
    description: '초대장 화면에 표시할 최신 모임 진행 정보',
  })
  meeting!: SpaceInvitationMeetingDto;
}

export class SpaceProfileListItemDto {
  @ApiProperty({
    format: 'uuid',
    example: '770e8400-e29b-41d4-a716-446655440000',
    description:
      '프로필 ID (UUID) — `POST /api/spaces/:roomId/session`의 `profileId`로 전달',
  })
  id!: string;

  @ApiProperty({
    example: '윤하',
    description: '참여자 닉네임',
  })
  nickname!: string;

  @ApiProperty({
    type: String,
    format: 'uri',
    nullable: true,
    example:
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
    description: '프로필 이미지 URL (미설정 시 `null`)',
  })
  photoUrl!: string | null;

  @ApiProperty({
    example: true,
    description: '모임장(방장) 여부',
  })
  isHost!: boolean;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-07T06:00:00.000Z',
    description: '모임 공간 최초 참여 시각 (ISO 8601 UTC)',
  })
  joinedAt!: string;
}

export class SpaceProfilesResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    type: [SpaceProfileListItemDto],
    description: '모임 공간 참여자 프로필 목록 (`joinedAt` 오름차순 정렬)',
  })
  profiles!: SpaceProfileListItemDto[];
}
