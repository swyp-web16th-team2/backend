import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../auth.entity.js';
import { MeetingVotingStateDto } from './meeting-voting-state.dto.js';

export class MeProfileDto {
  @ApiProperty({
    format: 'uuid',
    example: '770e8400-e29b-41d4-a716-446655440000',
    description: '현재 로그인한 참여자 프로필 ID (UUID)',
  })
  id!: string;

  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '소속 모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    example: '윤하',
    description: '모임 공간 내 참여자 닉네임',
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

export class MeSpaceDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  id!: string;

  @ApiProperty({
    example: '강남번개',
    description: '모임 공간 이름',
  })
  name!: string;
}

export class MeMeetingInputStatusDto {
  @ApiProperty({
    example: false,
    description: '출발 위치 입력 완료 여부',
  })
  startingPointCompleted!: boolean;

  @ApiProperty({
    example: false,
    description: '오늘의 취향 1~3개 선택 완료 여부',
  })
  tasteCompleted!: boolean;

  @ApiProperty({
    example: false,
    description: '희망 장소 제안(또는 건너뛰기) 완료 여부',
  })
  placeProposalCompleted!: boolean;
}

export class MeMeetingDto extends MeetingVotingStateDto {
  @ApiProperty({
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '최신 모임 회차 ID (UUID)',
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

  @ApiProperty({
    type: MeMeetingInputStatusDto,
    description: '현재 로그인한 사용자의 최신 모임 입력 단계별 완료 상태',
  })
  myInput!: MeMeetingInputStatusDto;

  @ApiProperty({
    example: false,
    description: '현재 로그인한 사용자의 최신 모임 후보 투표 제출 완료 여부',
  })
  myVoteCompleted!: boolean;
}

export class MeResponseDto {
  @ApiProperty({
    type: MeProfileDto,
    description: '현재 세션의 참여자 프로필 정보',
  })
  profile!: MeProfileDto;

  @ApiProperty({
    type: MeSpaceDto,
    description: '현재 세션이 소속된 모임 공간 요약 정보',
  })
  space!: MeSpaceDto;

  @ApiProperty({
    nullable: true,
    anyOf: [
      { $ref: getSchemaPath(MeMeetingDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
    description:
      '소속 공간의 최신 모임 진행 상태 (생성된 모임이 없으면 `null`)',
  })
  meeting!: MeMeetingDto | null;
}
