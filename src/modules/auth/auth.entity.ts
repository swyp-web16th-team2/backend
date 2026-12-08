export const MEETING_STATUS_VALUES = [
  'COLLECTING',
  'VOTING',
  'VOTE_CLOSED',
  'CONFIRMED',
  'ENDED',
] as const;

export const MEETING_STATUS_SWAGGER_DESCRIPTION =
  '모임 진행 상태 (COLLECTING: 모임 정보·취향/출발지/장소 제안 수집 중, VOTING: 투표 진행 중, VOTE_CLOSED: 투표 마감(확정 대기), CONFIRMED: 최종 모임 장소 확정 완료, ENDED: 모임 일정 종료)';

export type MeetingStatusValue = (typeof MEETING_STATUS_VALUES)[number];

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

export interface SessionMeetingSummary {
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
}

export interface AuthenticatedSession {
  sessionId: string;
  createdAt: Date;
  expiresAt: Date;
  profile: SessionProfile;
  space: SessionSpaceSummary;
  latestMeeting: SessionMeetingSummary | null;
}
