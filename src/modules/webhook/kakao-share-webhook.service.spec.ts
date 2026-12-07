import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../../redis/redis.service.js';
import type { SpaceShareService } from '../space/space-share.service.js';
import type { KakaoShareGateway } from './kakao-share.gateway.js';
import { KakaoShareWebhookService } from './kakao-share-webhook.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const MEETING_ID = '660e8400-e29b-41d4-a716-446655440000';

describe('KakaoShareWebhookService', () => {
  it('유효한 웹훅이면 SpaceShareService(isHost: true)를 호출하고 Socket.IO 성공 이벤트를 발행한다', async () => {
    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const votingAutoStartAt = new Date('2026-12-09T06:00:00.000Z');
    const recordShare = vi.fn(async () => ({
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt,
      votingAutoStartAt,
    }));
    const emitShareSuccess = vi.fn(async () => undefined);
    const set = vi.fn(async () => 'OK');

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      { configured: true, status: 'ready', set } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      chatType: 'DirectChat',
      resourceId: 'res-1',
    });

    expect(recordShare).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      isHost: true,
    });
    expect(emitShareSuccess).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt: sharedAt.toISOString(),
      votingAutoStartAt: votingAutoStartAt.toISOString(),
      chatType: 'DirectChat',
    });
    expect(result).toEqual({
      duplicate: false,
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt,
      votingAutoStartAt,
      chatType: 'DirectChat',
    });
  });

  it('동일 X-Kakao-Resource-ID 재전송 시 기록·소켓 발행을 생략하고 duplicate=true를 반환한다', async () => {
    const recordShare = vi.fn();
    const emitShareSuccess = vi.fn();
    const set = vi.fn(async () => null);

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      { configured: true, status: 'ready', set } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      chatType: 'MultiChat',
      resourceId: 'res-dup',
    });

    expect(recordShare).not.toHaveBeenCalled();
    expect(emitShareSuccess).not.toHaveBeenCalled();
    expect(result).toEqual({
      duplicate: true,
      spaceId: ROOM_ID,
      meetingId: null,
      sharedAt: null,
      votingAutoStartAt: null,
      chatType: 'MultiChat',
    });
  });

  it('Redis 중복 체크가 실패해도 fail-open으로 웹훅 처리를 계속한다', async () => {
    const recordShare = vi.fn(async () => ({
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt: null,
      votingAutoStartAt: null,
    }));
    const emitShareSuccess = vi.fn(async () => undefined);
    const set = vi.fn(async () => {
      throw new Error('redis timeout');
    });

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      { configured: true, status: 'ready', set } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      resourceId: 'res-err',
    });

    expect(recordShare).toHaveBeenCalledTimes(1);
    expect(emitShareSuccess).toHaveBeenCalledTimes(1);
    expect(result.duplicate).toBe(false);
  });
});
