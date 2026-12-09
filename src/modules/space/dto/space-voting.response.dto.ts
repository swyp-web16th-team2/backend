import { ApiProperty } from '@nestjs/swagger';
import {
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';

class PlaceCandidateDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: ['USER', 'AI'],
    description: '직접 제안(USER) 또는 AI 추천(AI)',
  })
  sourceType!: 'USER' | 'AI';

  @ApiProperty({ type: String, nullable: true, description: 'AI 추천 유형' })
  aiCategory!: string | null;

  @ApiProperty({ type: String, nullable: true })
  aiReason!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['DISTANCE', 'TRANSIT_TIME'],
  })
  aiBasis!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  category!: string | null;

  @ApiProperty()
  address!: string;

  @ApiProperty({ type: String, nullable: true })
  subwayLine!: string | null;

  @ApiProperty()
  latitude!: number;

  @ApiProperty()
  longitude!: number;

  @ApiProperty({ type: String, nullable: true })
  externalPlaceId!: string | null;
}

export class SpaceVotingStartResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ enum: ['VOTING'] })
  meetingStatus!: 'VOTING';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '최초 투표 시작 시각. 시각 기록이 없는 기존 회차는 null',
  })
  votingStartedAt!: string | null;
}

export class SpaceCandidatesResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ enum: MEETING_STATUS_VALUES })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  votingStartedAt!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    enum: [1, 2, 3],
    description:
      '투표 시작 시 고정된 1인당 선택 한도. 시작 전 또는 스냅샷이 없는 기존 회차는 null',
  })
  votingSelectionLimit!: number | null;

  @ApiProperty({
    type: [PlaceCandidateDto],
    description:
      '후보가 없으면 빈 배열. 시작 시 고정한 후보 목록은 추가 입장 후에도 유지됩니다.',
  })
  candidates!: PlaceCandidateDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['READY', 'PARTIAL', 'UNAVAILABLE'],
    description: '투표 시작 시 추천 결과. 미사용 또는 시작 전에는 null',
  })
  recommendationStatus!: string | null;
}
