import {
  canEndMeeting,
  computeDDay,
  isMeetingDayPassed,
} from './space-home.entity.js';

describe('computeDDay', () => {
  // 2026-12-07 20:00 KST
  const now = new Date('2026-12-07T11:00:00.000Z');

  it('모임이 오늘(KST)이면 0', () => {
    expect(computeDDay(new Date('2026-12-07T13:00:00.000Z'), now)).toBe(0);
  });

  it('남은 일수를 KST 날짜 기준으로 센다', () => {
    // 2026-12-10 18:00 KST
    expect(computeDDay(new Date('2026-12-10T09:00:00.000Z'), now)).toBe(3);
  });

  it('UTC로는 같은 날이어도 KST로 다음 날이면 1', () => {
    // 2026-12-08 00:30 KST (UTC로는 12-07 15:30)
    expect(computeDDay(new Date('2026-12-07T15:30:00.000Z'), now)).toBe(1);
  });

  it('모임 날짜가 지났으면 음수', () => {
    expect(computeDDay(new Date('2026-12-05T09:00:00.000Z'), now)).toBe(-2);
  });
});

describe('isMeetingDayPassed', () => {
  // 2026-12-07 18:00 KST
  const scheduledAt = new Date('2026-12-07T09:00:00.000Z');

  it('모임 당일이면 모임 시각이 지나도 false', () => {
    // 2026-12-07 23:59:59 KST
    expect(
      isMeetingDayPassed(scheduledAt, new Date('2026-12-07T14:59:59.000Z')),
    ).toBe(false);
  });

  it('다음 날 0시(KST)부터 true', () => {
    // 2026-12-08 00:00 KST
    expect(
      isMeetingDayPassed(scheduledAt, new Date('2026-12-07T15:00:00.000Z')),
    ).toBe(true);
  });
});

describe('canEndMeeting', () => {
  const scheduledAt = new Date('2026-12-07T09:00:00.000Z');
  // 2026-12-08 00:30 KST (다음 날)
  const after = new Date('2026-12-07T15:30:00.000Z');
  // 2026-12-07 21:00 KST (당일)
  const before = new Date('2026-12-07T12:00:00.000Z');

  it('모임장 + CONFIRMED + 모임 날짜 지남이면 true', () => {
    expect(canEndMeeting({ status: 'CONFIRMED', scheduledAt }, true, after)).toBe(
      true,
    );
  });

  it.each([
    ['모임원', 'CONFIRMED', false, after],
    ['확정 전', 'VOTE_CLOSED', true, after],
    ['이미 종료', 'ENDED', true, after],
    ['모임 당일', 'CONFIRMED', true, before],
  ] as const)('%s이면 false', (_label, status, isHost, now) => {
    expect(canEndMeeting({ status, scheduledAt }, isHost, now)).toBe(false);
  });
});
