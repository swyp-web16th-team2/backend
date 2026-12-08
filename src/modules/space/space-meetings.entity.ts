import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type { CreatedSpaceMeeting } from './space.entity.js';

export const NEW_MEETING_ALLOWED_PREVIOUS_STATUSES: ReadonlySet<MeetingStatusValue> =
  new Set(['CONFIRMED', 'ENDED']);

export interface CreateSpaceMeetingCommand {
  spaceId: string;
  profileId: string;
  isHost: boolean;
  meetingName: string;
  scheduledAt: Date;
  expectedMembers?: number;
}

export interface CreateSpaceMeetingResult {
  spaceId: string;
  spaceName: string;
  meeting: CreatedSpaceMeeting;
}
