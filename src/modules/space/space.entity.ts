import type {
  CreatedSession,
  MeetingStatusValue,
} from '../auth/auth.entity.js';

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

export interface CreatedSpaceMeeting {
  id: string;
  name: string;
  scheduledAt: Date;
  expectedMembers: number;
  currentMembers: number;
  status: MeetingStatusValue;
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
  meeting: {
    id: string;
    name: string;
    scheduledAt: Date;
    expectedMembers: number;
    currentMembers: number;
    isFull: boolean;
    status: MeetingStatusValue;
  };
}
