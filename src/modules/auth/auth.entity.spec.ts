import { describe, expect, it } from 'vitest';
import {
  MEETING_STATUS_VALUES,
  serializeMeetingVotingState,
  toMeetingVotingState,
} from './auth.entity.js';

const at = new Date('2026-12-11T09:00:00.000Z');

describe('모임 전체 투표 완료 판별', () => {
  it.each([
    ['COLLECTING', false],
    ['VOTING', false],
    ['VOTE_CLOSED', true],
    ['CONFIRMED', true],
    ['ENDED', true],
  ])('%s → isVotingCompleted=%s', (status, expected) => {
    const state = toMeetingVotingState({
      status,
      votingStartedAt: null,
      votingEndsAt: null,
      votingEndedAt: null,
      confirmedAt: null,
    });
    expect(state.isVotingCompleted).toBe(expected);
  });

  it('모든 MeetingStatus 값을 판별한다', () => {
    expect(MEETING_STATUS_VALUES).toHaveLength(5);
  });

  it('시각은 UTC ISO 8601 문자열, 없으면 null로 직렬화한다', () => {
    const state = toMeetingVotingState({
      status: 'CONFIRMED',
      votingStartedAt: at,
      votingEndsAt: at,
      votingEndedAt: at,
      confirmedAt: null,
    });
    expect(serializeMeetingVotingState(state)).toEqual({
      isVotingCompleted: true,
      votingStartedAt: '2026-12-11T09:00:00.000Z',
      votingEndsAt: '2026-12-11T09:00:00.000Z',
      votingEndedAt: '2026-12-11T09:00:00.000Z',
      confirmedAt: null,
    });
  });
});
