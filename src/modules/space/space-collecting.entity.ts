export const COLLECTING_SOCKET_EVENTS = {
  SUBSCRIBE: 'meeting:collecting:subscribe',
  UPDATED: 'meeting:collecting:updated',
} as const;

export const COLLECTING_REDIS_CHANNEL =
  'swyp:socket:meeting:collecting:updated';

export function collectingRoomName(spaceId: string): string {
  return `collecting:${spaceId}`;
}

export type CollectingTrigger =
  | 'input_updated'
  | 'voting_started'
  | 'ballot_updated'
  | 'voting_closed'
  | 'place_confirmed';

/** 개인정보 없는 경량 집계 신호. 상세 목록은 수신 후 GET /inputs로 재조회한다. */
export interface CollectingUpdatedPayload {
  spaceId: string;
  meetingId: string;
  expectedMembers: number;
  currentMembers: number;
  completedMembers: number;
  trigger: CollectingTrigger;
  updatedAt: string;
}

export type CollectingSnapshot = Omit<
  CollectingUpdatedPayload,
  'trigger' | 'updatedAt'
>;
