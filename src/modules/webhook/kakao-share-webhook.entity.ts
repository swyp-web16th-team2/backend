export const KAKAO_SHARE_SOCKET_EVENTS = {
  SUBSCRIBE: 'kakao:share:subscribe',
  SUCCESS: 'kakao:share:success',
} as const;

export const KAKAO_SHARE_REDIS_CHANNEL = 'swyp:socket:kakao-share:success';

export function shareRoomName(spaceId: string): string {
  return `share:${spaceId}`;
}

export interface KakaoShareSuccessEventPayload {
  spaceId: string;
  meetingId: string;
  sharedAt: string | null;
  votingAutoStartAt: string | null;
  chatType: string | null;
}

export interface HandleKakaoShareWebhookCommand {
  spaceId: string;
  chatType?: string;
  hashChatId?: string;
  resourceId?: string;
}

export interface HandleKakaoShareWebhookResult {
  duplicate: boolean;
  spaceId: string;
  meetingId: string | null;
  sharedAt: Date | null;
  votingAutoStartAt: Date | null;
  chatType: string | null;
}
