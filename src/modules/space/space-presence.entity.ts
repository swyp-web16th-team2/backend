/** 세션 쿠키(Path=/api)가 핸드셰이크에 실리도록 기본 /socket.io와 분리한 경로. */
export const PRESENCE_SOCKET_PATH = '/api/socket.io';

export const PRESENCE_SOCKET_EVENTS = {
  SUBSCRIBE: 'space:presence:subscribe',
  UPDATED: 'space:presence:updated',
} as const;

export function presenceRoomName(spaceId: string): string {
  return `presence:${spaceId}`;
}

/** 증감이 아니라 접속 중인 프로필 전체를 담는다. 받은 값으로 그대로 교체하면 된다. */
export interface PresenceUpdatedPayload {
  spaceId: string;
  onlineProfileIds: string[];
}

export type SubscribePresenceAck =
  { subscribed: false } | ({ subscribed: true } & PresenceUpdatedPayload);
