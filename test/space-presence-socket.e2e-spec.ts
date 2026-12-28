import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import {
  PRESENCE_SOCKET_EVENTS,
  PRESENCE_SOCKET_PATH,
  type PresenceUpdatedPayload,
  type SubscribePresenceAck,
} from './../src/modules/space/space-presence.entity.js';
import { SpacePresenceGateway } from './../src/modules/space/space-presence.gateway.js';
import { SpaceShareService } from './../src/modules/space/space-share.service.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);
const ALLOWED_ORIGIN = 'http://localhost:5173';

interface Member {
  spaceId: string;
  profileId: string;
  cookie: string;
}

describe.skipIf(!isLocalDb)('Space presence Socket.IO (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  let baseUrl: string;
  const spaceIds: string[] = [];
  const sockets: Socket[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        ...['space-create', 'space-join'].flatMap((k) => [
          `ratelimit:${k}:127.0.0.1`,
          `ratelimit:${k}:::1`,
        ]),
      );
    }
  }

  function toMember(res: request.Response): Member {
    const body = res.body as { spaceId: string; profile: { id: string } };
    const setCookie = res.headers['set-cookie'] as unknown as string[];
    const cookie = setCookie.find((c) => c.startsWith('moit_session='));
    // 브라우저가 이 경로의 핸드셰이크에 쿠키를 싣는 전제가 깨지면 실패해야 한다.
    const path = /Path=([^;]+)/.exec(cookie ?? '')?.[1] ?? '';
    expect(path).not.toBe('');
    expect(PRESENCE_SOCKET_PATH.startsWith(path)).toBe(true);
    return {
      spaceId: body.spaceId,
      profileId: body.profile.id,
      cookie: cookie?.split(';')[0] ?? '',
    };
  }

  async function createSpace(): Promise<Member> {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '접속모임',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname: '모임장', pin: '1234' },
      })
      .expect(201);
    const member = toMember(res);
    spaceIds.push(member.spaceId);
    return member;
  }

  async function join(spaceId: string): Promise<Member> {
    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({ nickname: '모임원', pin: '1234' })
      .expect(201);
    return toMember(res);
  }

  async function connect(
    cookie?: string,
    transport = 'websocket',
    origin = ALLOWED_ORIGIN,
  ): Promise<Socket> {
    const socket = io(baseUrl, {
      path: PRESENCE_SOCKET_PATH,
      transports: [transport],
      reconnection: false,
      forceNew: true,
      extraHeaders: { origin, ...(cookie ? { cookie } : {}) },
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  async function subscribe(socket: Socket, spaceId: string): Promise<string[]> {
    const ack = (await socket.emitWithAck(
      PRESENCE_SOCKET_EVENTS.SUBSCRIBE,
      spaceId,
    )) as SubscribePresenceAck;
    if (!ack.subscribed) {
      throw new Error('구독 실패');
    }
    expect(ack.spaceId).toBe(spaceId);
    return ack.onlineProfileIds.sort();
  }

  /** 마지막으로 받은 목록을 추적한다. */
  function track(socket: Socket): { online?: string[] } {
    const state: { online?: string[] } = {};
    socket.on(PRESENCE_SOCKET_EVENTS.UPDATED, (p: PresenceUpdatedPayload) => {
      state.online = p.onlineProfileIds.sort();
    });
    return state;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app, {
      corsOriginsEnv: ALLOWED_ORIGIN,
      swagger: { user: '', password: '', nodeEnv: 'test' },
    });
    await app.listen(0);
    baseUrl = await app.getUrl();
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    rateLimitGuard = app.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    while (sockets.length > 0) {
      sockets.pop()?.disconnect();
    }
    await clearRateLimits();
  });

  afterAll(async () => {
    await prisma.space.deleteMany({ where: { id: { in: spaceIds } } });
    await app.close();
  });

  it('비로그인 구독자도 목록을 받고, 접속·모든 탭 종료에 따라 목록이 바뀐다', async () => {
    const host = await createSpace();
    const member = await join(host.spaceId);

    const viewer = await connect();
    const seen = track(viewer);
    expect(await subscribe(viewer, host.spaceId)).toEqual([]);

    const hostTab1 = await connect(host.cookie);
    expect(await subscribe(hostTab1, host.spaceId)).toEqual([host.profileId]);
    const hostTab2 = await connect(host.cookie, 'polling');
    expect(await subscribe(hostTab2, host.spaceId)).toEqual([host.profileId]);
    await subscribe(await connect(member.cookie), host.spaceId);
    const both = [host.profileId, member.profileId].sort();
    await expect.poll(() => seen.online).toEqual(both);

    hostTab1.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    expect(seen.online).toEqual(both);

    hostTab2.disconnect();
    await expect
      .poll(() => seen.online, { timeout: 5_000 })
      .toEqual([member.profileId]);
  }, 15_000);

  it('다른 공간의 세션은 접속자로 세지 않고, 공간을 옮기면 이전 공간에서 빠진다', async () => {
    const a = await createSpace();
    const b = await createSpace();
    const viewer = await connect();
    const seen = track(viewer);
    await subscribe(viewer, a.spaceId);

    const socket = await connect(a.cookie);
    expect(await subscribe(socket, a.spaceId)).toEqual([a.profileId]);
    expect(await subscribe(socket, b.spaceId)).toEqual([]);
    await expect.poll(() => seen.online).toEqual([]);
  });

  it('연결된 채 로그아웃하면 세션 재확인 때 목록에서 빠진다', async () => {
    const host = await createSpace();
    const viewer = await connect();
    const seen = track(viewer);
    await subscribe(viewer, host.spaceId);
    await subscribe(await connect(host.cookie), host.spaceId);
    await expect.poll(() => seen.online).toEqual([host.profileId]);

    await request(app.getHttpServer())
      .delete('/api/session')
      .set('Cookie', host.cookie)
      .set('Origin', ALLOWED_ORIGIN)
      .expect(204);
    await app.get(SpacePresenceGateway).revalidateSessions();
    await expect.poll(() => seen.online).toEqual([]);
  });

  it('먼저 보낸 구독이 늦게 끝나도 마지막에 요청한 공간만 구독한다', async () => {
    const a = await createSpace();
    const b = await createSpace();
    const share = app.get(SpaceShareService);
    const hasSpace = share.hasSpace.bind(share);
    vi.spyOn(share, 'hasSpace').mockImplementation(async (id) => {
      if (id === a.spaceId) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      return hasSpace(id);
    });

    const socket = await connect(b.cookie);
    const first: Promise<SubscribePresenceAck> = socket.emitWithAck(
      PRESENCE_SOCKET_EVENTS.SUBSCRIBE,
      a.spaceId,
    );
    expect(await subscribe(socket, b.spaceId)).toEqual([b.profileId]);
    expect(await first).toEqual({ subscribed: false });
    expect(await subscribe(await connect(), b.spaceId)).toEqual([b.profileId]);
  });

  it('끊긴 연결은 상태를 자동 복구하지 않아 다시 구독해야 접속자로 센다', async () => {
    const host = await createSpace();
    const socket = await connect(host.cookie);
    await subscribe(socket, host.spaceId);
    // 복구에는 마지막으로 받은 이벤트의 오프셋이 필요하다.
    await subscribe(await connect(), host.spaceId);

    socket.io.engine.close();
    await expect.poll(() => socket.connected).toBe(false);
    const reconnected = new Promise<void>((resolve) => {
      socket.once('connect', resolve);
    });
    socket.connect();
    await reconnected;

    expect(socket.recovered).toBeFalsy();
    expect(await subscribe(await connect(), host.spaceId)).toEqual([]);
    expect(await subscribe(socket, host.spaceId)).toEqual([host.profileId]);
  });

  it('잘못된 공간은 subscribed:false, 허용되지 않은 Origin은 연결을 거부한다', async () => {
    const socket = await connect();
    for (const id of ['nope', '00000000-0000-4000-8000-000000000000']) {
      expect(
        await socket.emitWithAck(PRESENCE_SOCKET_EVENTS.SUBSCRIBE, id),
      ).toEqual({ subscribed: false });
    }
    await expect(
      connect(undefined, 'websocket', 'https://evil.example.com'),
    ).rejects.toThrow();
  });
});
