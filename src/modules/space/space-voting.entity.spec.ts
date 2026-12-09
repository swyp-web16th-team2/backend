import { AUTO_VOTING_DELAY_MS } from './space-share.entity.js';
import { canOpenVoting, votingSelectionLimit } from './space-voting.entity.js';

describe('투표 시작 조건', () => {
  const sharedAt = new Date('2026-12-07T00:00:00Z');
  const deadline = new Date(sharedAt.getTime() + AUTO_VOTING_DELAY_MS);
  const meeting = { expectedMembers: 4, sharedAt };

  it('최초 공유 시각부터 정확히 48시간이 지난 때부터 완료자가 2명이면 시작한다', () => {
    expect(canOpenVoting(meeting, 2, new Date(+deadline - 1), false)).toBe(
      false,
    );
    expect(canOpenVoting(meeting, 2, deadline, false)).toBe(true);
    expect(canOpenVoting(meeting, 1, deadline, false)).toBe(false);
    expect(
      canOpenVoting({ ...meeting, sharedAt: null }, 2, deadline, false),
    ).toBe(false);
  });

  it('공유 전에도 전원 완료 또는 모임장 수동 시작 조건을 평가한다', () => {
    const unshared = { ...meeting, sharedAt: null };
    expect(canOpenVoting(unshared, 3, deadline, false)).toBe(false);
    expect(canOpenVoting(unshared, 4, deadline, false)).toBe(true);
    expect(canOpenVoting(unshared, 2, deadline, true)).toBe(true);
    expect(canOpenVoting(unshared, 1, deadline, true)).toBe(false);
  });

  it.each([
    [1, 1],
    [4, 1],
    [5, 2],
    [8, 2],
    [9, 3],
  ])('후보가 %i개이면 선택 한도를 %i개로 고정한다', (candidateCount, limit) => {
    expect(votingSelectionLimit(candidateCount)).toBe(limit);
  });
});
