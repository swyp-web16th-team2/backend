import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { COLLECTING_SOCKET_EVENTS } from './../src/modules/space/space-collecting.entity.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

interface CollectingPayload {
  spaceId: string;
  meetingId: string;
  expectedMembers: number;
  currentMembers: number;
  completedMembers: number;
  trigger: string;
  updatedAt: string;
}

function cookieOf(setCookie: unknown): string {
  const headers = Array.isArray(setCookie) ? (setCookie as string[]) : [];
  const header = headers.find((h) => h.startsWith('swyp_session='));
  expect(header).toBeDefined();
  return header ?? '';
}

function connect(url: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const client = createSocketClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });
}

describe.skipIf(!isLocalDb)('Collecting Socket.IO (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  let baseUrl: string;
  const createdSpaceIds: string[] = [];
  const openSockets: Socket[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        ...[
          'space-create',
          'space-join',
          'space-my-input-put',
          'space-settings-patch',
        ].flatMap((k) => [`ratelimit:${k}:127.0.0.1`, `ratelimit:${k}:::1`]),
      );
    }
  }

  async function createSpace() {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '수집모임',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname: '모임장', pin: '1234' },
      })
      .expect(201);
    const body = res.body as { spaceId: string; meeting: { id: string } };
    createdSpaceIds.push(body.spaceId);
    return {
      spaceId: body.spaceId,
      meetingId: body.meeting.id,
      cookie: cookieOf(res.headers['set-cookie']),
    };
  }

  async function subscribe(spaceId: string): Promise<Socket> {
    const socket = await connect(baseUrl);
    openSockets.push(socket);
    const ack = await socket.emitWithAck(
      COLLECTING_SOCKET_EVENTS.SUBSCRIBE,
      spaceId,
    );
    expect(ack).toEqual({ subscribed: true, spaceId });
    return socket;
  }

  function nextUpdate(socket: Socket): Promise<CollectingPayload> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('meeting:collecting:updated 타임아웃')),
        3000,
      );
      socket.once(COLLECTING_SOCKET_EVENTS.UPDATED, (p: CollectingPayload) => {
        clearTimeout(timer);
        resolve(p);
      });
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app, {
      corsOriginsEnv: 'http://localhost:5173',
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
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    await clearRateLimits();
  });

  afterAll(async () => {
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({ where: { id: { in: createdSpaceIds } } });
    }
    await app.close();
  });

  it('잘못된 roomId·없는 공간은 subscribed:false를 돌려준다', async () => {
    const socket = await connect(baseUrl);
    openSockets.push(socket);
    expect(
      await socket.emitWithAck(COLLECTING_SOCKET_EVENTS.SUBSCRIBE, 'bad'),
    ).toEqual({ subscribed: false });
    expect(
      await socket.emitWithAck(
        COLLECTING_SOCKET_EVENTS.SUBSCRIBE,
        '00000000-0000-4000-8000-000000000000',
      ),
    ).toEqual({ subscribed: false });
  });

  it('COLLECTING 상태에서 PUT /my-input 성공 시에만 구독자에게 집계 이벤트를 보내고 다른 공간이나 참가·설정 변경·VOTING 이후에는 보내지 않는다', async () => {
    const host = await createSpace();
    const other = await createSpace();
    const socket = await subscribe(host.spaceId);
    const otherSocket = await subscribe(other.spaceId);
    const receivedEvents: CollectingPayload[] = [];
    socket.on(COLLECTING_SOCKET_EVENTS.UPDATED, (p: CollectingPayload) => {
      receivedEvents.push(p);
    });
    let leaked = false;
    otherSocket.on(COLLECTING_SOCKET_EVENTS.UPDATED, () => {
      leaked = true;
    });

    // 신규 참가(POST /profiles)는 이벤트를 발행하지 않음
    await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/profiles`)
      .send({ nickname: '멤버1', pin: '5678' })
      .expect(201);

    // 설정 수정(PATCH /spaces/:roomId)도 이벤트를 발행하지 않음
    await request(app.getHttpServer())
      .patch(`/api/spaces/${host.spaceId}`)
      .set('Cookie', host.cookie)
      .send({ spaceName: '이름변경' })
      .expect(200);

    await new Promise((r) => setTimeout(r, 200));
    expect(receivedEvents).toHaveLength(0);

    // COLLECTING 상태에서 PUT /my-input 성공 시에만 input_updated 발행
    const pending = nextUpdate(socket);
    await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페', '야경'],
      })
      .expect(200);
    const inputUpdated = await pending;
    expect(inputUpdated).toMatchObject({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      expectedMembers: 4,
      completedMembers: 1,
      currentMembers: 2,
      trigger: 'input_updated',
    });
    expect(Number.isNaN(Date.parse(inputUpdated.updatedAt))).toBe(false);
    expect(Object.keys(inputUpdated).sort()).toEqual(
      [
        'spaceId',
        'meetingId',
        'expectedMembers',
        'currentMembers',
        'completedMembers',
        'trigger',
        'updatedAt',
      ].sort(),
    );

    // VOTING 상태 전환 후에는 PUT /my-input(409)도, 신규 참가도 이벤트를 발행하지 않음
    await prisma.meeting.update({
      where: { id: host.meetingId },
      data: { status: 'VOTING' },
    });
    await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/profiles`)
      .send({ nickname: '멤버2', pin: '5678' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: '역삼역',
          address: '서울 강남구 테헤란로 156',
          latitude: 37.5006,
          longitude: 127.0365,
        },
        tastes: ['맛집', '카페', '야경'],
      })
      .expect(409);

    // CONFIRMED 후 새 모임 생성(POST /meetings)도 이벤트를 발행하지 않음
    await prisma.meeting.update({
      where: { id: host.meetingId },
      data: { status: 'CONFIRMED' },
    });
    await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings`)
      .set('Cookie', host.cookie)
      .send({
        meetingName: '신년번개',
        scheduledAt: '2026-12-28T18:00:00+09:00',
      })
      .expect(201);

    await new Promise((r) => setTimeout(r, 300));
    expect(receivedEvents).toHaveLength(1);
    expect(leaked).toBe(false);
  });

  it('롤백된(실패한) 요청은 이벤트를 발행하지 않는다', async () => {
    const host = await createSpace();
    const socket = await subscribe(host.spaceId);
    let received = false;
    socket.on(COLLECTING_SOCKET_EVENTS.UPDATED, () => {
      received = true;
    });

    // 검증 실패 PUT /my-input → 400 및 이벤트 미발행
    await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페'],
      })
      .expect(400);

    await new Promise((r) => setTimeout(r, 300));
    expect(received).toBe(false);
  });
});
