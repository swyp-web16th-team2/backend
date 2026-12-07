export const AUTO_VOTING_DELAY_MS = 48 * 60 * 60 * 1000;

export interface RecordSpaceShareCommand {
  spaceId: string;
  isHost: boolean;
}

export interface SpaceShareResult {
  spaceId: string;
  meetingId: string;
  sharedAt: Date | null;
  votingAutoStartAt: Date | null;
}

export function computeVotingAutoStartAt(sharedAt: Date | null): Date | null {
  if (!sharedAt) {
    return null;
  }
  return new Date(sharedAt.getTime() + AUTO_VOTING_DELAY_MS);
}
