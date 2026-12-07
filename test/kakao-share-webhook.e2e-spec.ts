import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { AUTO_VOTING_DELAY_MS } from './../src/modules/space/space-share.entity.js';
import { KAKAO_SHARE_SOCKET_EVENTS } from './../src/modules/webhook/kakao-share-webhook.entity.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const TEST_KAKAO_ADMIN_KEY = 'e2e-test-kakao-admin-key';
const TEST_ALLOWED_ORIGIN = 'http://localhost:5173';
const TEST_BLOCKED_ORIGIN = 'https://evil-origin.example.com';

function connectWebSocket(url: string, origin?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const client = createSocketClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      ...(origin ? { extraHeaders: { origin } } : {}),
    });

    const onConnect = (): void => {
      cleanup();
      resolve(client);
    };
    const onError = (error: Error): void => {
      cleanup();
      client.disconnect();
      reject(error);
    };
    const cleanup = (): void => {
      client.off('connect', onConnect);
      client.off('connect_error', onError);
    };

    client.on('connect', onConnect);
    client.on('connect_error', onError);
  });
}

describe.skipIf(!isLocalDb)('Kakao Share Webhook & Socket.IO (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  let baseUrl: string;
  const createdSpaceIds: string[] = [];
  const usedResourceIds: string[] = [];
  const openSockets: Socket[] = [];
  const originalKakaoKey = process.env.KAKAO_ADMIN_KEY;

  async function clearState(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        ...usedResourceIds.map((id) => `kakao:webhook:resource:${id}`),
      );
    }
    usedResourceIds.length = 0;
  }

  async function createSpace(): Promise<{ roomId: string; meetingId: string }> {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '웹훅모임',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname: '모임장',
          pin: '1234',
        },
      })
      .expect(201);

    const body = res.body as {
      spaceId: string;
      meeting: { id: string };
    };
    createdSpaceIds.push(body.spaceId);
    return { roomId: body.spaceId, meetingId: body.meeting.id };
  }

  beforeAll(async () => {
    process.env.KAKAO_ADMIN_KEY = TEST_KAKAO_ADMIN_KEY;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app, {
      corsOriginsEnv: TEST_ALLOWED_ORIGIN,
      swagger: { user: '', password: '', nodeEnv: 'test' },
    });
    await app.listen(0);
    baseUrl = await app.getUrl();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    rateLimitGuard = app.get(RateLimitGuard);
    await clearState();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.env.KAKAO_ADMIN_KEY = TEST_KAKAO_ADMIN_KEY;
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    await clearState();
  });

  afterAll(async () => {
    if (originalKakaoKey === undefined) {
      delete process.env.KAKAO_ADMIN_KEY;
    } else {
      process.env.KAKAO_ADMIN_KEY = originalKakaoKey;
    }
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds } },
      });
    }
    await clearState();
    await app.close();
  });

  it('허용되지 않은 Origin의 WebSocket 연결은 차단하고 허용된 Origin만 연결된다', async () => {
    await expect(
      connectWebSocket(baseUrl, TEST_BLOCKED_ORIGIN),
    ).rejects.toThrow();

    const allowedSocket = await connectWebSocket(baseUrl, TEST_ALLOWED_ORIGIN);
    openSockets.push(allowedSocket);
    expect(allowedSocket.connected).toBe(true);
  });

  it('KAKAO_ADMIN_KEY 미설정 시 /health는 200을 유지하고 웹훅은 503(INTERNAL_SERVER_ERROR)으로 fail-closed 된다', async () => {
    delete process.env.KAKAO_ADMIN_KEY;

    await request(app.getHttpServer()).get('/health').expect(200);

    const res = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .send({
        shareRequestId: '550e8400-e29b-41d4-a716-446655440000',
      })
      .expect(503);

    expect(res.body).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('유효한 웹훅(JSON/URL-encoded)은 DB sharedAt을 1회 기록하고 구독 소켓에 1회만 이벤트를 전파하며 중복·오류 요청은 전파하지 않는다', async () => {
    const { roomId, meetingId } = await createSpace();
    const client = await connectWebSocket(baseUrl, TEST_ALLOWED_ORIGIN);
    openSockets.push(client);

    const receivedEvents: unknown[] = [];
    client.on(KAKAO_SHARE_SOCKET_EVENTS.SUCCESS, (payload) => {
      receivedEvents.push(payload);
    });

    const ack = await client.emitWithAck(
      KAKAO_SHARE_SOCKET_EVENTS.SUBSCRIBE,
      roomId,
    );
    expect(ack).toEqual({ subscribed: true, spaceId: roomId });

    // 인증 실패(401)와 입력 검증 실패(400)는 소켓 이벤트를 발행하지 않아야 한다.
    const unauthorizedRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', 'KakaoAK wrong-key')
      .send({ shareRequestId: roomId })
      .expect(401);
    expect(unauthorizedRes.body).toMatchObject({
      code: 'KAKAO_WEBHOOK_UNAUTHORIZED',
    });

    const invalidBodyRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .send({ shareRequestId: 'invalid-uuid' })
      .expect(400);
    expect(invalidBodyRes.body).toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .send({ shareRequestId: '00000000-0000-4000-8000-000000000000' })
      .expect(404);

    // 1) 정상 JSON 웹훅: 200 OK + DB sharedAt 1회 기록 + 소켓 이벤트 1건 수신
    const resourceId = `kakao-res-${roomId}-1`;
    usedResourceIds.push(resourceId);

    const eventPromise = new Promise<Record<string, unknown>>((resolve) => {
      client.once(KAKAO_SHARE_SOCKET_EVENTS.SUCCESS, resolve);
    });

    const webhookRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .set('X-Kakao-Resource-ID', resourceId)
      .send({
        CHAT_TYPE: 'DirectChat',
        HASH_CHAT_ID: 'hash-abc',
        shareRequestId: roomId,
      })
      .expect(200);

    const body = webhookRes.body as {
      duplicate: boolean;
      spaceId: string;
      meetingId: string;
      sharedAt: string;
      votingAutoStartAt: string;
      chatType: string | null;
    };
    expect(body.duplicate).toBe(false);
    expect(body.spaceId).toBe(roomId);
    expect(body.meetingId).toBe(meetingId);
    expect(typeof body.sharedAt).toBe('string');
    const sharedDate = new Date(body.sharedAt);
    expect(body.votingAutoStartAt).toBe(
      new Date(sharedDate.getTime() + AUTO_VOTING_DELAY_MS).toISOString(),
    );
    expect(body.chatType).toBe('DirectChat');

    const socketPayload = await eventPromise;
    expect(socketPayload).toEqual({
      spaceId: roomId,
      meetingId,
      sharedAt: body.sharedAt,
      votingAutoStartAt: body.votingAutoStartAt,
      chatType: 'DirectChat',
    });
    expect(receivedEvents).toHaveLength(1);

    const dbMeeting = await prisma.meeting.findUnique({
      where: { id: meetingId },
      select: { sharedAt: true },
    });
    expect(dbMeeting?.sharedAt?.toISOString()).toBe(body.sharedAt);

    // 2) 동일 X-Kakao-Resource-ID 재전송: 200 OK + duplicate: true + 소켓 이벤트 미발행
    const dupRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .set('X-Kakao-Resource-ID', resourceId)
      .send({
        CHAT_TYPE: 'DirectChat',
        HASH_CHAT_ID: 'hash-abc',
        shareRequestId: roomId,
      })
      .expect(200);
    expect(dupRes.body).toEqual({
      duplicate: true,
      spaceId: roomId,
      meetingId: null,
      sharedAt: null,
      votingAutoStartAt: null,
      chatType: 'DirectChat',
    });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(receivedEvents).toHaveLength(1);

    // 3) 새로운 리소스 ID + x-www-form-urlencoded 요청: 기존 sharedAt 유지 + 2번째 이벤트 수신
    const secondResourceId = `kakao-res-${roomId}-2`;
    usedResourceIds.push(secondResourceId);

    const secondEventPromise = new Promise<Record<string, unknown>>(
      (resolve) => {
        client.once(KAKAO_SHARE_SOCKET_EVENTS.SUCCESS, resolve);
      },
    );

    const formRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .set('X-Kakao-Resource-ID', secondResourceId)
      .type('form')
      .send({
        CHAT_TYPE: 'MultiChat',
        HASH_CHAT_ID: 'hash-def',
        shareRequestId: roomId,
      })
      .expect(200);

    expect(formRes.body).toEqual({
      duplicate: false,
      spaceId: roomId,
      meetingId,
      sharedAt: body.sharedAt,
      votingAutoStartAt: body.votingAutoStartAt,
      chatType: 'MultiChat',
    });

    const secondPayload = await secondEventPromise;
    expect(secondPayload.chatType).toBe('MultiChat');
    expect(receivedEvents).toHaveLength(2);

    // 4) 마감 상태(VOTE_CLOSED) 모임: 409 MEETING_SHARE_CLOSED + 소켓 이벤트 미발행
    await prisma.meeting.update({
      where: { id: meetingId },
      data: { status: 'VOTE_CLOSED' },
    });

    const thirdResourceId = `kakao-res-${roomId}-3`;
    usedResourceIds.push(thirdResourceId);

    const closedRes = await request(app.getHttpServer())
      .post('/api/webhooks/kakao-share')
      .set('Authorization', `KakaoAK ${TEST_KAKAO_ADMIN_KEY}`)
      .set('X-Kakao-Resource-ID', thirdResourceId)
      .send({ shareRequestId: roomId })
      .expect(409);
    expect(closedRes.body).toMatchObject({
      code: 'MEETING_SHARE_CLOSED',
    });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(receivedEvents).toHaveLength(2);
  });

  it('Swagger OpenAPI 스펙에 POST /api/webhooks/kakao-share 경로가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = res.body.paths as Record<string, Record<string, unknown>>;
    expect(paths['/api/webhooks/kakao-share']?.post).toBeDefined();
  });
});
