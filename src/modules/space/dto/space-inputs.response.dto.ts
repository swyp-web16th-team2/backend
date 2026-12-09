import { ApiProperty } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';

export class SpaceInputMemberDto {
  @ApiProperty({ format: 'uuid', description: '프로필 ID (UUID)' })
  profileId!: string;

  @ApiProperty({ example: '윤하', description: '닉네임' })
  nickname!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/uploads/profile/a.png',
    description: '프로필 사진 경로 (없으면 `null`)',
  })
  photoUrl!: string | null;

  @ApiProperty({ description: '모임장 여부' })
  isHost!: boolean;

  @ApiProperty({ description: '요청한 세션 본인 여부' })
  isMe!: boolean;

  @ApiProperty({
    example: '강남역',
    description: '출발 위치 이름. 화면에서는 "OO역 출발"로 표시',
  })
  startingPointName!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-07T06:05:00.000Z',
    description:
      '출발지·취향·장소 제안 3단계 완료 시각 중 가장 늦은 시각 (ISO 8601 UTC)',
  })
  completedAt!: string;
}

export class SpaceInputsResponseDto {
  @ApiProperty({ format: 'uuid', description: '모임 공간 ID (UUID)' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid', description: '최신 모임 회차 ID (UUID)' })
  meetingId!: string;

  @ApiProperty({
    enum: MEETING_STATUS_VALUES,
    example: 'COLLECTING',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({ example: 4, description: '모임장이 설정한 예상 인원 (M)' })
  expectedMembers!: number;

  @ApiProperty({ example: 3, description: '현재 참가한 모임원 수' })
  currentMembers!: number;

  @ApiProperty({
    example: 2,
    description: '3단계 입력을 모두 마친 멤버 수 (N, `members.length`와 동일)',
  })
  completedMembers!: number;

  @ApiProperty({
    description:
      '`completedMembers >= 2`인 인원 조건을 표시. 수동 시작 API에서 모임장 권한·현재 상태·후보도 검사',
  })
  canStartVoting!: boolean;

  @ApiProperty({
    format: 'date-time',
    description: '모임 생성 시각 (ISO 8601 UTC)',
  })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '모임장 최초 초대 링크 공유 시각 (없으면 `null`)',
  })
  sharedAt!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '`sharedAt + 48시간` 자동 투표 전환 예정 시각 (없으면 `null`)',
  })
  votingAutoStartAt!: string | null;

  @ApiProperty({
    type: [SpaceInputMemberDto],
    description:
      '입력을 모두 마친 멤버. 모임장 우선, 이후 완료 시각·id 오름차순',
  })
  members!: SpaceInputMemberDto[];
}
