import type { MeetingStatusValue } from '../auth/auth.entity.js';

// 스페이스 홈(FEAT-019)과 모임 종료(FEAT-027)에서 쓰는 도메인 타입과 계산 함수.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HomeConfirmedPlace {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

/** Repository가 DB에서 읽어 오는 홈 원본 데이터. */
export interface SpaceHomeSnapshot {
  spaceId: string;
  spaceName: string;
  memberCount: number;
  meeting: {
    id: string;
    name: string;
    status: MeetingStatusValue;
    scheduledAt: Date;
    endedAt: Date | null;
    confirmedPlace: HomeConfirmedPlace | null;
  };
}

/** 홈 API가 돌려주는 값. */
export interface SpaceHomeResult {
  spaceId: string;
  spaceName: string;
  memberCount: number;
  meetingId: string;
  meetingName: string;
  status: MeetingStatusValue;
  scheduledAt: Date;
  dDay: number;
  isHost: boolean;
  confirmedPlace: HomeConfirmedPlace | null;
  canEnd: boolean;
  endedAt: Date | null;
}

export interface EndMeetingCommand {
  spaceId: string;
  meetingId: string;
  isHost: boolean;
}

/** 종료 판단에 필요한 모임 정보. */
export interface MeetingEndTarget {
  id: string;
  status: MeetingStatusValue;
  scheduledAt: Date;
  endedAt: Date | null;
}

export interface MeetingEndResult {
  meetingId: string;
  status: MeetingStatusValue;
  endedAt: Date | null;
}

/** KST 기준 날짜를 일 단위 정수로 바꾼다(1970-01-01 KST = 0). */
function kstDayNumber(date: Date): number {
  return Math.floor((date.getTime() + KST_OFFSET_MS) / DAY_MS);
}

/**
 * KST 날짜 기준 D-Day. 모임 날이 오늘이면 0, 3일 남으면 3, 하루 지났으면 -1.
 * 시각은 보지 않고 날짜만 비교한다(밤 11시에 봐도 내일 모임이면 1).
 */
export function computeDDay(scheduledAt: Date, now: Date): number {
  return kstDayNumber(scheduledAt) - kstDayNumber(now);
}

/**
 * 모임 날짜(KST)가 지났는지. 피그마 기준 '약속 당일 24시부터' 종료 버튼이 보인다.
 * 종료 버튼 노출(canEnd)과 종료 API가 같은 기준을 쓴다.
 */
export function isMeetingDayPassed(scheduledAt: Date, now: Date): boolean {
  return kstDayNumber(now) > kstDayNumber(scheduledAt);
}

/** 모임장 + 확정 상태 + 모임 날짜 지남이면 종료할 수 있다. */
export function canEndMeeting(
  meeting: Pick<MeetingEndTarget, 'status' | 'scheduledAt'>,
  isHost: boolean,
  now: Date,
): boolean {
  return (
    isHost &&
    meeting.status === 'CONFIRMED' &&
    isMeetingDayPassed(meeting.scheduledAt, now)
  );
}
