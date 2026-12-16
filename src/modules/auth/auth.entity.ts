import { votingDeadline } from '../space/space-voting.entity.js';

export const MEETING_STATUS_VALUES = [
  'COLLECTING',
  'VOTING',
  'VOTE_CLOSED',
  'CONFIRMED',
  'ENDED',
] as const;

export const MEETING_STATUS_SWAGGER_DESCRIPTION =
  '모임 진행 상태 (COLLECTING: 모임 정보·취향/출발지/장소 제안 수집 중, VOTING: 투표 진행 중, VOTE_CLOSED: 투표 마감(확정 대기), CONFIRMED: 최종 모임 장소 확정 완료, ENDED: 모임 일정 종료)';

/** 공유 URL 진입 라우팅 기준표 (초대장·내 정보 API 문서 공용) */
export const SHARE_URL_ROUTING_DESCRIPTION =
  '공유 URL 진입 라우팅 기준: `COLLECTING` → 초대장·입력 단계 / `VOTING` → 투표 페이지 / `VOTE_CLOSED` → 투표 결과 및 확정 대기 / `CONFIRMED`·`ENDED` → 모임 홈.';

export type MeetingStatusValue = (typeof MEETING_STATUS_VALUES)[number];

const VOTING_COMPLETED_STATUSES: ReadonlySet<MeetingStatusValue> = new Set([
  'VOTE_CLOSED',
  'CONFIRMED',
  'ENDED',
]);

/** 모임 전체 투표 진행·완료 판별 정보 (공유 URL 진입 라우팅용). 개인 투표 여부(myVoteCompleted)와 무관하다. */
export interface MeetingVotingState {
  isVotingCompleted: boolean;
  votingStartedAt: Date | null;
  votingEndsAt: Date | null;
  votingEndedAt: Date | null;
  confirmedAt: Date | null;
}

export function toMeetingVotingState(meeting: {
  status: string;
  votingStartedAt: Date | null;
  votingEndsAt: Date | null;
  votingEndedAt: Date | null;
  confirmedAt: Date | null;
}): MeetingVotingState {
  return {
    isVotingCompleted: VOTING_COMPLETED_STATUSES.has(
      meeting.status as MeetingStatusValue,
    ),
    votingStartedAt: meeting.votingStartedAt,
    votingEndsAt:
      meeting.votingEndsAt ??
      (meeting.status === 'VOTING'
        ? votingDeadline(meeting.votingStartedAt)
        : null),
    votingEndedAt: meeting.votingEndedAt,
    confirmedAt: meeting.confirmedAt,
  };
}

export function serializeMeetingVotingState(state: MeetingVotingState) {
  return {
    isVotingCompleted: state.isVotingCompleted,
    votingStartedAt: state.votingStartedAt?.toISOString() ?? null,
    votingEndsAt: state.votingEndsAt?.toISOString() ?? null,
    votingEndedAt: state.votingEndedAt?.toISOString() ?? null,
    confirmedAt: state.confirmedAt?.toISOString() ?? null,
  };
}

export interface CreatedSession {
  rawToken: string;
  expiresAt: Date;
}

export interface SessionProfile {
  id: string;
  spaceId: string;
  nickname: string;
  photoUrl: string | null;
  isHost: boolean;
  joinedAt: Date;
}

export interface SessionSpaceSummary {
  id: string;
  name: string;
}

export interface SessionMeetingInputStatus {
  startingPointCompleted: boolean;
  tasteCompleted: boolean;
  placeProposalCompleted: boolean;
}

export function toSessionMeetingInputStatus(
  row: {
    startingPointCompletedAt: Date | null;
    tasteCompletedAt: Date | null;
    placeProposalCompletedAt: Date | null;
  } | null,
): SessionMeetingInputStatus {
  return {
    startingPointCompleted: row?.startingPointCompletedAt != null,
    tasteCompleted: row?.tasteCompletedAt != null,
    placeProposalCompleted: row?.placeProposalCompletedAt != null,
  };
}

export interface SessionMeetingSummary extends MeetingVotingState {
  id: string;
  name: string;
  scheduledAt: Date;
  expectedMembers: number;
  currentMembers: number;
  status: MeetingStatusValue;
  createdAt: Date;
  sharedAt: Date | null;
  votingAutoStartAt: Date | null;
  myInput: SessionMeetingInputStatus;
  myVoteCompleted: boolean;
}

export interface AuthenticatedSession {
  sessionId: string;
  createdAt: Date;
  expiresAt: Date;
  profile: SessionProfile;
  space: SessionSpaceSummary;
  latestMeeting: SessionMeetingSummary | null;
}
