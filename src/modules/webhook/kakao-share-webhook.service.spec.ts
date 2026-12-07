import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../../redis/redis.service.js';
import type { SpaceShareService } from '../space/space-share.service.js';
import type { KakaoShareGateway } from './kakao-share.gateway.js';
import { KakaoShareWebhookService } from './kakao-share-webhook.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const MEETING_ID = '660e8400-e29b-41d4-a716-446655440000';

describe('KakaoShareWebhookService', () => {
  it('유효한 웹훅이면 recordShare 성공 후 중복 키를 저장하고 Socket.IO 이벤트를 발행한다', async () => {
    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const votingAutoStartAt = new Date('2026-12-09T06:00:00.000Z');
    const recordShare = vi.fn(async () => ({
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt,
      votingAutoStartAt,
    }));
    const emitShareSuccess = vi.fn(async () => undefined);
    const exists = vi.fn(async () => 0);
    const set = vi.fn(async () => 'OK');

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      {
        configured: true,
        status: 'ready',
        exists,
        set,
      } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      chatType: 'DirectChat',
      resourceId: 'res-1',
    });

    expect(exists).toHaveBeenCalledWith('kakao:webhook:resource:res-1');
    expect(recordShare).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      isHost: true,
    });
    expect(set).toHaveBeenCalledWith(
      'kakao:webhook:resource:res-1',
      '1',
      'EX',
      86_400,
      'NX',
    );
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

  it('recordShare가 일시 실패하면 중복 키를 저장하지 않아 재시도를 막지 않는다', async () => {
    const recordShare = vi.fn(async () => {
      throw new Error('transient db failure');
    });
    const emitShareSuccess = vi.fn();
    const exists = vi.fn(async () => 0);
    const set = vi.fn();

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      {
        configured: true,
        status: 'ready',
        exists,
        set,
      } as unknown as RedisService,
    );

    await expect(
      service.handleShareWebhook({
        spaceId: ROOM_ID,
        resourceId: 'res-retry',
      }),
    ).rejects.toThrow('transient db failure');

    expect(set).not.toHaveBeenCalled();
    expect(emitShareSuccess).not.toHaveBeenCalled();
  });

  it('동일 X-Kakao-Resource-ID 재전송 시 기록·소켓 발행을 생략하고 duplicate=true를 반환한다', async () => {
    const recordShare = vi.fn();
    const emitShareSuccess = vi.fn();
    const exists = vi.fn(async () => 1);
    const set = vi.fn();

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      {
        configured: true,
        status: 'ready',
        exists,
        set,
      } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      chatType: 'MultiChat',
      resourceId: 'res-dup',
    });

    expect(recordShare).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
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
    const exists = vi.fn(async () => {
      throw new Error('redis timeout');
    });
    const set = vi.fn(async () => {
      throw new Error('redis timeout');
    });

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      {
        configured: true,
        status: 'ready',
        exists,
        set,
      } as unknown as RedisService,
    );

    const result = await service.handleShareWebhook({
      spaceId: ROOM_ID,
      resourceId: 'res-err',
    });

    expect(recordShare).toHaveBeenCalledTimes(1);
    expect(emitShareSuccess).toHaveBeenCalledTimes(1);
    expect(result.duplicate).toBe(false);
  });

  it('Redis가 미설정이거나 ready가 아니면 exists/set을 전혀 호출하지 않는다', async () => {
    const recordShare = vi.fn(async () => ({
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt: null,
      votingAutoStartAt: null,
    }));
    const emitShareSuccess = vi.fn(async () => undefined);
    const exists = vi.fn();
    const set = vi.fn();

    const service = new KakaoShareWebhookService(
      { recordShare } as unknown as SpaceShareService,
      { emitShareSuccess } as unknown as KakaoShareGateway,
      {
        configured: false,
        status: 'wait',
        exists,
        set,
      } as unknown as RedisService,
    );

    await service.handleShareWebhook({
      spaceId: ROOM_ID,
      resourceId: 'res-idle',
    });

    expect(exists).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(recordShare).toHaveBeenCalledTimes(1);
    expect(emitShareSuccess).toHaveBeenCalledTimes(1);
  });
});
