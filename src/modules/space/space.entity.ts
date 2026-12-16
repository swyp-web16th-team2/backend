import {
  serializeMeetingVotingState,
  toMeetingVotingState,
  type CreatedSession,
  type MeetingStatusValue,
  type MeetingVotingState,
  type SessionMeetingInputStatus,
} from '../auth/auth.entity.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';

export const MAX_SPACE_MEMBERS = 8;

export interface CreateSpaceCommand {
  spaceName: string;
  scheduledAt: Date;
  expectedMembers: number;
  host: {
    nickname: string;
    pin: string;
    photoUrl: string | null;
  };
}

export interface CreatedSpaceMeeting extends MeetingVotingState {
  id: string;
  name: string;
  scheduledAt: Date;
  expectedMembers: number;
  currentMembers: number;
  status: MeetingStatusValue;
  createdAt: Date;
  sharedAt: Date | null;
  votingAutoStartAt: Date | null;
}

export interface MeetingRowForSummary {
  id: string;
  name: string;
  scheduledAt: Date;
  expectedMembers: number;
  status: string;
  createdAt: Date;
  sharedAt: Date | null;
  votingStartedAt: Date | null;
  votingEndsAt: Date | null;
  votingEndedAt: Date | null;
  confirmedAt: Date | null;
}

export function toCreatedSpaceMeeting(
  meeting: MeetingRowForSummary,
  currentMembers: number,
): CreatedSpaceMeeting {
  return {
    id: meeting.id,
    name: meeting.name,
    scheduledAt: meeting.scheduledAt,
    expectedMembers: meeting.expectedMembers,
    currentMembers,
    status: meeting.status as MeetingStatusValue,
    createdAt: meeting.createdAt,
    sharedAt: meeting.sharedAt,
    votingAutoStartAt: computeVotingAutoStartAt(meeting.sharedAt),
    ...toMeetingVotingState(meeting),
  };
}

export function serializeCreatedSpaceMeeting(meeting: CreatedSpaceMeeting) {
  return {
    id: meeting.id,
    name: meeting.name,
    scheduledAt: meeting.scheduledAt.toISOString(),
    expectedMembers: meeting.expectedMembers,
    currentMembers: meeting.currentMembers,
    status: meeting.status,
    createdAt: meeting.createdAt.toISOString(),
    sharedAt: meeting.sharedAt?.toISOString() ?? null,
    votingAutoStartAt: meeting.votingAutoStartAt?.toISOString() ?? null,
    ...serializeMeetingVotingState(meeting),
  };
}

export interface CreatedSpaceHostProfile {
  id: string;
  nickname: string;
  photoUrl: string | null;
  isHost: boolean;
}

export interface CreatedSpaceWithoutSession {
  spaceId: string;
  spaceName: string;
  meeting: CreatedSpaceMeeting;
  profile: CreatedSpaceHostProfile;
}

export interface CreatedSpaceResult extends CreatedSpaceWithoutSession {
  session: CreatedSession;
}

export interface SpaceInvitationInfo {
  spaceId: string;
  spaceName: string;
  hostNickname: string;
  meeting: CreatedSpaceMeeting & { isFull: boolean };
}

export interface SpaceProfileSummary {
  id: string;
  nickname: string;
  photoUrl: string | null;
  isHost: boolean;
  joinedAt: Date;
}

export interface SpaceProfilesResult {
  spaceId: string;
  profiles: SpaceProfileSummary[];
}

export interface JoinSpaceCommand {
  roomId: string;
  nickname: string;
  pin: string;
  photoUrl: string | null;
  previousSessionToken?: string;
}

export interface LoginSpaceCommand {
  roomId: string;
  profileId: string;
  pin: string;
  previousSessionToken?: string;
}

export type LoginSpaceMeeting = CreatedSpaceMeeting & {
  myInput: SessionMeetingInputStatus;
  myVoteCompleted: boolean;
};

export interface LoginSpaceResult {
  spaceId: string;
  spaceName: string;
  meeting: LoginSpaceMeeting;
  profile: CreatedSpaceHostProfile;
  session: CreatedSession;
}

export interface MemberAuthCandidate {
  id: string;
  spaceId: string;
  spaceName: string;
  nickname: string;
  photoUrl: string | null;
  pinHash: string;
  isHost: boolean;
  meeting: LoginSpaceMeeting;
}

export type MemberAuthLookupResult =
  | { spaceFound: false }
  | { spaceFound: true; member: MemberAuthCandidate | null };
