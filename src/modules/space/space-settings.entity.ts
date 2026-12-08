import type { CreatedSpaceMeeting } from './space.entity.js';

export interface UpdateSpaceSettingsCommand {
  spaceId: string;
  profileId: string;
  isHost: boolean;
  spaceName?: string;
  meetingName?: string;
  scheduledAt?: Date;
}

export interface SpaceSettingsResult {
  spaceId: string;
  spaceName: string;
  meeting: CreatedSpaceMeeting | null;
}
