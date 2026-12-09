import type { MeetingStatusValue } from '../auth/auth.entity.js';

export const MIN_MEMBERS_TO_START_VOTING = 2;

export const COMPLETED_INPUT_FILTER = {
  startingPointCompletedAt: { not: null },
  tasteCompletedAt: { not: null },
  placeProposalCompletedAt: { not: null },
} as const;

export interface SpaceInputMember {
  profileId: string;
  nickname: string;
  photoUrl: string | null;
  isHost: boolean;
  startingPointName: string;
  completedAt: Date;
}

export interface SpaceInputsSnapshot {
  spaceId: string;
  meetingId: string;
  meetingStatus: MeetingStatusValue;
  expectedMembers: number;
  currentMembers: number;
  createdAt: Date;
  sharedAt: Date | null;
  members: SpaceInputMember[];
}
