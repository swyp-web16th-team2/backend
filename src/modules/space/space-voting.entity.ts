import type { MeetingStatusValue } from '../auth/auth.entity.js';
import { MIN_MEMBERS_TO_START_VOTING } from './space-inputs.entity.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';

export interface VotingPlaceCandidate {
  id: string;
  sourceType: 'USER' | 'AI';
  proposerNicknames: string[];
  proposerCount: number;
  aiCategory: string | null;
  aiReason: string | null;
  aiBasis: string | null;
  name: string;
  category: string | null;
  address: string;
  subwayLine: string | null;
  latitude: number;
  longitude: number;
  externalPlaceId: string | null;
}

export interface MeetingCandidates {
  spaceId: string;
  meetingId: string;
  meetingStatus: MeetingStatusValue;
  votingStartedAt: Date | null;
  votingEndsAt: Date | null;
  votingSelectionLimit: number | null;
  recommendationStatus: string | null;
  candidates: VotingPlaceCandidate[];
  myCandidateIds: string[];
  submittedBallotCount: number;
}

export interface VotingStartResult {
  started: boolean;
  votingStartedAt: Date | null;
  votingEndsAt: Date | null;
}

export function canOpenVoting(
  meeting: { expectedMembers: number; sharedAt: Date | null },
  completedMembers: number,
  now: Date,
  manual: boolean,
): boolean {
  if (completedMembers < MIN_MEMBERS_TO_START_VOTING) {
    return false;
  }
  const deadline = computeVotingAutoStartAt(meeting.sharedAt);
  return (
    manual ||
    completedMembers >= meeting.expectedMembers ||
    (deadline !== null && now >= deadline)
  );
}

export function votingSelectionLimit(candidateCount: number): number {
  if (candidateCount <= 4) return 1;
  if (candidateCount <= 8) return 2;
  return 3;
}

const VOTING_DURATION_MS = 48 * 60 * 60 * 1000;

export function votingDeadline(startedAt: Date | null): Date | null {
  return startedAt && new Date(startedAt.getTime() + VOTING_DURATION_MS);
}
