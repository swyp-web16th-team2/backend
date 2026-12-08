import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../../redis/redis.service.js';
import {
  COLLECTING_REDIS_CHANNEL,
  COLLECTING_SOCKET_EVENTS,
  type CollectingSnapshot,
  collectingRoomName,
} from './space-collecting.entity.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import type { SpaceShareService } from './space-share.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const snapshot: CollectingSnapshot = {
  spaceId: ROOM_ID,
  meetingId: '660e8400-e29b-41d4-a716-446655440000',
  expectedMembers: 4,
  currentMembers: 3,
  completedMembers: 2,
};

function make(
  opts: { exists?: boolean; snap?: CollectingSnapshot | null } = {},
) {
  const share = {
    hasSpace: vi.fn(async () => opts.exists ?? true),
    getCollectingSnapshot: vi.fn(async () =>
      opts.snap === undefined ? snapshot : opts.snap,
    ),
  };
  const redis = { configured: false, status: 'wait' };
  const gateway = new SpaceCollectingGateway(
    redis as unknown as RedisService,
    share as unknown as SpaceShareService,
  );
  const emit = vi.fn();
  const to = vi.fn(() => ({ emit }));
  gateway.server = { to } as never;
  return { gateway, share, redis, emit, to };
}

describe('SpaceCollectingGateway', () => {
  it('유효한 roomId와 존재하는 공간이면 collecting:<id> 룸에 가입한다', async () => {
    const { gateway } = make();
    const join = vi.fn(async () => undefined);

    const ack = await gateway.handleSubscribe({ join } as never, ROOM_ID);

    expect(join).toHaveBeenCalledWith(collectingRoomName(ROOM_ID));
    expect(ack).toEqual({ subscribed: true, spaceId: ROOM_ID });
  });

  it('UUID가 아니거나 없는 공간이면 가입하지 않는다', async () => {
    const join = vi.fn();
    const bad = make();
    expect(await bad.gateway.handleSubscribe({ join } as never, 'x')).toEqual({
      subscribed: false,
    });
    expect(bad.share.hasSpace).not.toHaveBeenCalled();

    const missing = make({ exists: false });
    expect(
      await missing.gateway.handleSubscribe({ join } as never, ROOM_ID),
    ).toEqual({ subscribed: false });
    expect(join).not.toHaveBeenCalled();
  });

  it('Redis가 없으면 로컬 룸으로 집계 payload를 발행한다', async () => {
    const { gateway, emit, to } = make();

    await gateway.publishUpdated(ROOM_ID, 'input_updated');

    expect(to).toHaveBeenCalledWith(collectingRoomName(ROOM_ID));
    expect(emit).toHaveBeenCalledWith(
      COLLECTING_SOCKET_EVENTS.UPDATED,
      expect.objectContaining({
        ...snapshot,
        trigger: 'input_updated',
        updatedAt: expect.any(String),
      }),
    );
  });

  it('Redis가 ready면 채널로 publish하고 로컬 emit은 하지 않는다', async () => {
    const { gateway, redis, emit } = make();
    const publish = vi.fn(async () => 1);
    Object.assign(redis, { configured: true, status: 'ready', publish });
    (gateway as unknown as { subscriberReady: boolean }).subscriberReady = true;

    await gateway.publishUpdated(ROOM_ID, 'member_joined');

    expect(publish).toHaveBeenCalledWith(
      COLLECTING_REDIS_CHANNEL,
      expect.stringContaining('"trigger":"member_joined"'),
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it('Redis publish가 실패하면 로컬 emit으로 폴백한다', async () => {
    const { gateway, redis, emit } = make();
    Object.assign(redis, {
      configured: true,
      status: 'ready',
      publish: vi.fn(async () => {
        throw new Error('down');
      }),
    });
    (gateway as unknown as { subscriberReady: boolean }).subscriberReady = true;

    await gateway.publishUpdated(ROOM_ID, 'settings_updated');

    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('모임이 없거나 조회가 실패해도 예외를 던지지 않고 발행하지 않는다', async () => {
    const none = make({ snap: null });
    await expect(
      none.gateway.publishUpdated(ROOM_ID, 'input_updated'),
    ).resolves.toBeUndefined();
    expect(none.emit).not.toHaveBeenCalled();

    const broken = make();
    broken.share.getCollectingSnapshot.mockRejectedValue(new Error('db'));
    await expect(
      broken.gateway.publishUpdated(ROOM_ID, 'input_updated'),
    ).resolves.toBeUndefined();
    expect(broken.emit).not.toHaveBeenCalled();
  });
});
