import type { MeetingStatusValue } from '../auth/auth.entity.js';
import { MIN_MEMBERS_TO_START_VOTING } from './space-inputs.entity.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';

export interface VotingPlaceCandidate {
  id: string;
  sourceType: 'USER' | 'AI';
  proposerNicknames: string[];
  proposerCount: number;
  voteCount: number | null;
  isLeading: boolean;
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
  votingEndedAt: Date | null;
  confirmedCandidateId: string | null;
  myCandidateIds: string[];
  submittedBallotCount: number;
  allMembersVoted: boolean;
  canCloseVoting: boolean;
  result: ReturnType<typeof summarizeVoting> | null;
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
export const MIN_BALLOTS_TO_CLOSE = 2;

export function votingDeadline(startedAt: Date | null): Date | null {
  return startedAt && new Date(startedAt.getTime() + VOTING_DURATION_MS);
}

export function countCandidateVotes(
  candidateIds: string[],
  ballots: { candidateIds: string[] }[],
): number[] {
  const counts = new Map<string, number>();
  for (const ballot of ballots) {
    for (const id of new Set(ballot.candidateIds)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return candidateIds.map((id) => counts.get(id) ?? 0);
}

export function summarizeVoting(candidateIds: string[], totals: number[]) {
  const highest = Math.max(0, ...totals);
  return {
    candidates: candidateIds.map((candidateId, index) => ({
      candidateId,
      voteCount: totals[index] ?? 0,
    })),
    winningCandidateIds:
      highest === 0
        ? []
        : candidateIds.filter((_, index) => totals[index] === highest),
  };
}

export interface VotingCloseResult {
  changed: boolean;
  meetingId: string;
  meetingStatus: MeetingStatusValue;
  votingEndedAt: Date;
  result: ReturnType<typeof summarizeVoting>;
}
