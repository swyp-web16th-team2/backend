import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { AUTO_VOTING_DELAY_MS } from './../src/modules/space/space-share.entity.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

function extractSessionHeader(setCookieHeader: unknown): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter((v): v is string => typeof v === 'string')
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];
  const sessionHeader = headers.find((h) => h.startsWith('swyp_session='));
  expect(sessionHeader).toBeDefined();
  const match = /^swyp_session=([^;]+)/.exec(sessionHeader ?? '');
  expect(match?.[1]).toBeTruthy();
  return sessionHeader ?? '';
}

describe.skipIf(!isLocalDb)('Space Share API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        'ratelimit:space-join:127.0.0.1',
        'ratelimit:space-join:::1',
        'ratelimit:space-share:127.0.0.1',
        'ratelimit:space-share:::1',
        'ratelimit:space-share-read:127.0.0.1',
        'ratelimit:space-share-read:::1',
      );
    }
  }

  async function createSpaceAsHost(nickname = '모임장') {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '강남번개',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname,
          pin: '1234',
        },
      })
      .expect(201);

    const body = res.body as {
      spaceId: string;
      meeting: { id: string };
    };
    createdSpaceIds.push(body.spaceId);
    return {
      spaceId: body.spaceId,
      meetingId: body.meeting.id,
      cookie: extractSessionHeader(res.headers['set-cookie']),
    };
  }

  async function joinSpace(roomId: string, nickname: string) {
    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${roomId}/profiles`)
      .send({ nickname, pin: '5678' })
      .expect(201);

    return extractSessionHeader(res.headers['set-cookie']);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
    rateLimitGuard = moduleRef.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearRateLimits();
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds.splice(0) } },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('미인증·잘못된 UUID·타 스페이스 세션이면 401·400·403을 반환한다', async () => {
    const spaceA = await createSpaceAsHost('방장A');
    const spaceB = await createSpaceAsHost('방장B');

    const unauth = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/share`)
      .expect(401);
    expect(unauth.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const invalidRoom = await request(app.getHttpServer())
      .post('/api/spaces/not-a-uuid/share')
      .set('Cookie', spaceA.cookie)
      .expect(400);
    expect(invalidRoom.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const crossSpace = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/share`)
      .set('Cookie', spaceB.cookie)
      .expect(403);
    expect(crossSpace.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });
  });

  it('모임장 최초 공유 시 sharedAt과 +48시간 votingAutoStartAt을 원자적으로 기록하고 모임원·재호출은 기존 값을 유지한다', async () => {
    const host = await createSpaceAsHost('모임장');
    const memberCookie = await joinSpace(host.spaceId, '일반멤버');

    // 모임장 공유 전 일반 모임원 공유 시 sharedAt은 null 유지
    const memberBefore = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', memberCookie)
      .expect(200);
    expect(memberBefore.body).toEqual({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      sharedAt: null,
      votingAutoStartAt: null,
    });

    // 모임장이 동시에 3번 공유를 호출해도 하나의 sharedAt만 기록되고 모두 동일 값 반환
    const hostCalls = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/spaces/${host.spaceId}/share`)
        .set('Cookie', host.cookie),
      request(app.getHttpServer())
        .post(`/api/spaces/${host.spaceId}/share`)
        .set('Cookie', host.cookie),
      request(app.getHttpServer())
        .post(`/api/spaces/${host.spaceId}/share`)
        .set('Cookie', host.cookie),
    ]);

    for (const res of hostCalls) {
      expect(res.status).toBe(200);
    }

    const firstBody = hostCalls[0].body as {
      spaceId: string;
      meetingId: string;
      sharedAt: string;
      votingAutoStartAt: string;
    };
    expect(typeof firstBody.sharedAt).toBe('string');
    const sharedDate = new Date(firstBody.sharedAt);
    expect(firstBody.votingAutoStartAt).toBe(
      new Date(sharedDate.getTime() + AUTO_VOTING_DELAY_MS).toISOString(),
    );

    for (const res of hostCalls) {
      expect(res.body).toEqual(firstBody);
    }

    const dbMeeting = await prisma.meeting.findUnique({
      where: { id: host.meetingId },
      select: { sharedAt: true },
    });
    expect(dbMeeting?.sharedAt?.toISOString()).toBe(firstBody.sharedAt);

    // 모임장 공유 후 일반 모임원이 재공유해도 기존 sharedAt이 그대로 반환된다
    const memberAfter = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', memberCookie)
      .expect(200);
    expect(memberAfter.body).toEqual(firstBody);
  });

  it('VOTING 중에는 공유를 허용하되 sharedAt을 새로 찍지 않고, VOTE_CLOSED·CONFIRMED·ENDED에서는 409를 반환한다', async () => {
    const host = await createSpaceAsHost('모임장');

    await prisma.meeting.update({
      where: { id: host.meetingId },
      data: { status: 'VOTING' },
    });

    const votingShare = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(votingShare.body).toEqual({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      sharedAt: null,
      votingAutoStartAt: null,
    });

    for (const status of ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'] as const) {
      await prisma.meeting.update({
        where: { id: host.meetingId },
        data: { status },
      });

      const closedRes = await request(app.getHttpServer())
        .post(`/api/spaces/${host.spaceId}/share`)
        .set('Cookie', host.cookie)
        .expect(409);
      expect(closedRes.body).toMatchObject({
        code: 'MEETING_SHARE_CLOSED',
      });
    }
  });

  it('GET /api/spaces/:roomId/share는 부수 효과 없이 공유 상태를 조회한다', async () => {
    const host = await createSpaceAsHost('모임장');

    const beforeShare = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(beforeShare.body).toEqual({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      sharedAt: null,
      votingAutoStartAt: null,
    });

    const recorded = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(recorded.body.sharedAt).toBeTypeOf('string');

    const afterShare = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/share`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(afterShare.body).toEqual(recorded.body);
  });

  it('Swagger 문서에 GET/POST /api/spaces/{roomId}/share 경로가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (res.body as { paths?: Record<string, unknown> }).paths;
    const endpoint = paths?.['/api/spaces/{roomId}/share'] as
      Record<string, unknown> | undefined;
    expect(endpoint?.get).toBeDefined();
    expect(endpoint?.post).toBeDefined();
  });
});
