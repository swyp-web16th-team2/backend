export type MeetingStatusValue =
  'COLLECTING' | 'VOTING' | 'VOTE_CLOSED' | 'CONFIRMED' | 'ENDED';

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
