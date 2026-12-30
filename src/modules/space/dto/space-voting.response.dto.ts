import { ApiProperty } from '@nestjs/swagger';
import {
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';
import {
  CANDIDATE_CATEGORY_GROUPS,
  type CandidateCategoryGroup,
} from '../space-place-normalize.js';

class PlaceCandidateDto {
  @ApiProperty({ format: 'uuid', description: '회차 내 장소 후보 ID' })
  id!: string;

  @ApiProperty({
    enum: ['USER', 'AI'],
    description: '직접 제안(USER) 또는 AI 추천(AI)',
  })
  sourceType!: 'USER' | 'AI';

  @ApiProperty({
    type: [String],
    description:
      '해당 장소를 직접 제안한 모임원의 현재 닉네임 목록. 입장 순서로 정렬하며 AI 후보에는 빈 배열을 반환합니다.',
    example: ['모임장', '참가자'],
  })
  proposerNicknames!: string[];

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      '해당 장소를 직접 제안한 모임원 수. proposerNicknames의 길이와 같으며 AI 후보는 0입니다.',
    example: 2,
  })
  proposerCount!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    nullable: true,
    description:
      '투표 진행 중이거나 마감 후 이 후보를 선택한 모임원 수. 투표 시작 전(COLLECTING)에는 null이며, 마감 후에는 result.candidates와 같은 최종 득표 수를 반환합니다.',
    example: 2,
  })
  voteCount!: number | null;

  @ApiProperty({
    type: Boolean,
    description:
      '투표 진행 중 1표 이상을 받은 현재 최다 득표 후보이면 true. 공동 선두는 모두 true이며 득표가 없거나 투표 진행 상태가 아니면 false입니다.',
  })
  isLeading!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'AI 추천 유형. 중간 지점(MIDPOINT), 공통 취향(COMMON_TASTE), 주변 인기 장소(NEARBY, 지금 제일 HOT한). NEARBY 후보가 여러 개일 수 있습니다. 직접 제안은 sourceType이 USER이며 aiCategory는 null입니다.',
    example: 'MIDPOINT',
  })
  aiCategory!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'AI 추천 카드에 표시할 이유. 직접 제안 또는 이유 정보가 없으면 null입니다.',
  })
  aiReason!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['DISTANCE', 'TRANSIT_TIME'],
    description:
      'AI 중간 지점 계산 기준. 직선거리(DISTANCE) 또는 대중교통 시간(TRANSIT_TIME)이며, 직접 제안 또는 기준 정보가 없으면 null입니다.',
  })
  aiBasis!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '장소 업종 또는 분류. 정보가 없으면 null입니다.',
  })
  category!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: CANDIDATE_CATEGORY_GROUPS,
    description:
      '카드 배지용 정규화 카테고리. 역(STATION), 식당(FOOD), 카페·디저트(CAFE), 술집(BAR), 놀거리(PLAY)이며 분류할 수 없으면 null입니다.',
    example: 'CAFE',
  })
  categoryGroup!: CandidateCategoryGroup | null;

  @ApiProperty({ description: '후보 장소의 전체 주소' })
  address!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '역을 포함한 모든 후보의 구 이름과 법정동 이름입니다. 원본 주소에서 확인할 수 없으면 후보 좌표로 조회하며, 확인하지 못하면 null을 반환합니다.',
    example: '서초구 잠원동',
  })
  displayAddress!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '지하철 노선 표시 문자열. 정보가 없으면 null입니다.',
  })
  subwayLine!: string | null;

  @ApiProperty({
    type: [String],
    maxItems: 4,
    uniqueItems: true,
    description:
      '후보의 기존 노선을 우선하고 직선거리 1.5km 이내 역의 노선을 가까운 순으로 추가해 중복 없이 최대 4개를 반환합니다. 해당 노선이 없으면 노선 정보가 있는 최인접 역의 노선 하나를 반환하며, 사용할 노선 데이터가 없으면 빈 배열입니다.',
    example: ['3호선', '수인분당선', 'GTX-A'],
  })
  subwayLines!: string[];

  @ApiProperty()
  latitude!: number;

  @ApiProperty()
  longitude!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '외부 장소 데이터 식별자. 정보가 없으면 null입니다. 후보 식별에는 id를 사용합니다.',
  })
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

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '투표 시작 시각 + 48시간',
  })
  votingEndsAt!: string | null;
}

export class VotingCandidateTotalDto {
  @ApiProperty({ format: 'uuid' })
  candidateId!: string;

  @ApiProperty({ type: Number, minimum: 0 })
  voteCount!: number;
}

export class VotingResultDto {
  @ApiProperty({ type: [VotingCandidateTotalDto] })
  candidates!: VotingCandidateTotalDto[];

  @ApiProperty({ type: 'array', items: { type: 'string', format: 'uuid' } })
  winningCandidateIds!: string[];
}

export class VotingBallotResponseDto {
  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ type: 'array', items: { type: 'string', format: 'uuid' } })
  candidateIds!: string[];

  @ApiProperty({ format: 'date-time' })
  submittedAt!: string;
}

export class VotingCloseResponseDto {
  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ enum: MEETING_STATUS_VALUES })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({ format: 'date-time' })
  votingEndedAt!: string;

  @ApiProperty({ type: VotingResultDto })
  result!: VotingResultDto;
}

export class VotingConfirmationResponseDto {
  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ enum: MEETING_STATUS_VALUES })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({ format: 'uuid' })
  candidateId!: string;

  @ApiProperty({ format: 'date-time' })
  confirmedAt!: string;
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
    type: String,
    format: 'date-time',
    nullable: true,
    description: '투표 시작 시각 + 48시간',
  })
  votingEndsAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  votingEndedAt!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  confirmedCandidateId!: string | null;

  @ApiProperty({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    description: '요청자가 마지막으로 선택한 후보 ID',
  })
  myCandidateIds!: string[];

  @ApiProperty({ type: Number, description: '투표를 제출한 모임원 수' })
  submittedBallotCount!: number;

  @ApiProperty({
    type: Boolean,
    description: '현재 공간 모임원 전원이 제출했는지 여부',
  })
  allMembersVoted!: boolean;

  @ApiProperty({
    type: Boolean,
    description: '요청자가 모임장이며 현재 수동 마감할 수 있는지 여부',
  })
  canCloseVoting!: boolean;

  @ApiProperty({
    type: VotingResultDto,
    nullable: true,
    description: '마감 후 집계 결과',
  })
  result!: VotingResultDto | null;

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
