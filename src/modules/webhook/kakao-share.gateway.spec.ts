import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../../redis/redis.service.js';
import type { SpaceShareService } from '../space/space-share.service.js';
import { KakaoShareGateway } from './kakao-share.gateway.js';
import {
  KAKAO_SHARE_REDIS_CHANNEL,
  KAKAO_SHARE_SOCKET_EVENTS,
  type KakaoShareSuccessEventPayload,
  shareRoomName,
} from './kakao-share-webhook.entity.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('KakaoShareGateway', () => {
  const makeSpaceShareService = (exists = true) =>
    ({
      hasSpace: vi.fn(async () => exists),
    }) as unknown as SpaceShareService;

  it('유효한 UUID이고 존재하는 공간이면 kakao:share:subscribe 수신 시 share:<roomId> 룸에 가입한다', async () => {
    const spaceShareService = makeSpaceShareService(true);
    const gateway = new KakaoShareGateway(
      { configured: false } as unknown as RedisService,
      spaceShareService,
    );
    const join = vi.fn(async () => undefined);

    const ack = await gateway.handleSubscribe({ join } as never, ROOM_ID);

    expect(spaceShareService.hasSpace).toHaveBeenCalledWith(ROOM_ID);
    expect(join).toHaveBeenCalledWith(shareRoomName(ROOM_ID));
    expect(ack).toEqual({ subscribed: true, spaceId: ROOM_ID });
  });

  it('유효하지 않은 roomId면 룸에 가입하지 않는다', async () => {
    const spaceShareService = makeSpaceShareService(true);
    const gateway = new KakaoShareGateway(
      { configured: false } as unknown as RedisService,
      spaceShareService,
    );
    const join = vi.fn(async () => undefined);

    const ack = await gateway.handleSubscribe({ join } as never, 'not-a-uuid');

    expect(spaceShareService.hasSpace).not.toHaveBeenCalled();
    expect(join).not.toHaveBeenCalled();
    expect(ack).toEqual({ subscribed: false });
  });

  it('존재하지 않는 spaceId면 룸에 가입하지 않는다', async () => {
    const spaceShareService = makeSpaceShareService(false);
    const gateway = new KakaoShareGateway(
      { configured: false } as unknown as RedisService,
      spaceShareService,
    );
    const join = vi.fn(async () => undefined);

    const ack = await gateway.handleSubscribe({ join } as never, ROOM_ID);

    expect(spaceShareService.hasSpace).toHaveBeenCalledWith(ROOM_ID);
    expect(join).not.toHaveBeenCalled();
    expect(ack).toEqual({ subscribed: false });
  });

  it('Redis 미연결 상태에서는 로컬 Socket.IO 룸으로 직접 kakao:share:success를 발행한다', async () => {
    const gateway = new KakaoShareGateway(
      {
        configured: false,
        status: 'wait',
      } as unknown as RedisService,
      makeSpaceShareService(true),
    );
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    gateway.server = { to } as never;

    const payload: KakaoShareSuccessEventPayload = {
      spaceId: ROOM_ID,
      meetingId: '660e8400-e29b-41d4-a716-446655440000',
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
      chatType: 'DirectChat',
    };

    await gateway.emitShareSuccess(payload);

    expect(to).toHaveBeenCalledWith(shareRoomName(ROOM_ID));
    expect(emit).toHaveBeenCalledWith(
      KAKAO_SHARE_SOCKET_EVENTS.SUCCESS,
      payload,
    );
  });

  it('Redis가 ready이고 구독자가 준비됐으면 Pub/Sub 채널로 publish한다', async () => {
    const publish = vi.fn(async () => 1);
    const subscribe = vi.fn(async () => 1);
    const fakeSubscriber = {
      on: vi.fn(),
      connect: vi.fn(async () => undefined),
      subscribe,
      disconnect: vi.fn(),
    };
    const fakeRedis = {
      configured: true,
      status: 'ready',
      publish,
      duplicate: vi.fn(() => fakeSubscriber),
    } as unknown as RedisService;

    const gateway = new KakaoShareGateway(
      fakeRedis,
      makeSpaceShareService(true),
    );
    await gateway.onModuleInit();

    const payload: KakaoShareSuccessEventPayload = {
      spaceId: ROOM_ID,
      meetingId: '660e8400-e29b-41d4-a716-446655440000',
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
      chatType: 'MultiChat',
    };

    await gateway.emitShareSuccess(payload);

    expect(subscribe).toHaveBeenCalledWith(KAKAO_SHARE_REDIS_CHANNEL);
    expect(publish).toHaveBeenCalledWith(
      KAKAO_SHARE_REDIS_CHANNEL,
      JSON.stringify(payload),
    );
  });
});
