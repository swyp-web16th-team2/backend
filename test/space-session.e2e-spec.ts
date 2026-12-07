import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { hashSessionToken } from './../src/modules/auth/session-token.js';
import { SessionRepository } from './../src/modules/auth/session.repository.js';
import { SessionService } from './../src/modules/auth/session.service.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

function extractSessionCookie(setCookieHeader: unknown): {
  header: string;
  rawToken: string;
} {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter((v): v is string => typeof v === 'string')
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];
  const sessionHeader = headers.find((h) => h.startsWith('swyp_session='));
  expect(sessionHeader).toBeDefined();
  const match = /^swyp_session=([^;]+)/.exec(sessionHeader ?? '');
  expect(match?.[1]).toBeTruthy();
  return {
    header: sessionHeader ?? '',
    rawToken: decodeURIComponent(match?.[1] ?? ''),
  };
}

describe.skipIf(!isLocalDb)('Space & Session API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  async function clearSpaceCreateRateLimit(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        'ratelimit:space-create:203.0.113.50',
        'ratelimit:space-create:203.0.113.51',
        'ratelimit:space-info:127.0.0.1',
        'ratelimit:space-info:::1',
      );
    }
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
    await clearSpaceCreateRateLimit();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearSpaceCreateRateLimit();
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds.splice(0) } },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /api/spaces는 공간·모임장·초기 모임·세션을 생성하고 정확한 DTO와 쿠키를 반환한다', async () => {
    const scheduledAt = '2026-12-20T18:30:00.000Z';
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '👨‍👩‍👧‍👦🎉모임1234', // 정확히 8 그래핌 클러스터
        scheduledAt,
        expectedMembers: 4,
        host: {
          nickname: '윤하🙂',
          pin: '2580',
          photoUrl: null,
        },
      })
      .expect(201);

    const spaceId = (res.body as { spaceId: string }).spaceId;
    createdSpaceIds.push(spaceId);

    const { header, rawToken } = extractSessionCookie(
      res.headers['set-cookie'],
    );
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Path=/api');
    expect(header).toContain('SameSite=Lax');

    expect(res.body).toEqual({
      spaceId: expect.any(String),
      spaceName: '👨‍👩‍👧‍👦🎉모임1234',
      meeting: {
        id: expect.any(String),
        name: '👨‍👩‍👧‍👦🎉모임1234',
        scheduledAt,
        expectedMembers: 4,
        currentMembers: 1,
        status: 'COLLECTING',
      },
      profile: {
        id: expect.any(String),
        nickname: '윤하🙂',
        photoUrl: null,
        isHost: true,
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('pinHash');
    expect(JSON.stringify(res.body)).not.toContain('tokenHash');
    expect(JSON.stringify(res.body)).not.toContain('ownerProfileId');

    const dbProfile = await prisma.profile.findFirstOrThrow({
      where: { spaceId },
    });
    expect(dbProfile.pinHash).toMatch(/^scrypt\$/);
    expect(dbProfile.pinHash).not.toContain('2580');

    const dbSession = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(rawToken) },
    });
    expect(dbSession?.profileId).toBe(dbProfile.id);
  });

  it('POST /api/spaces는 검증 실패 시 400 VALIDATION_ERROR를 반환한다', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '아홉글자넘는모임명',
        scheduledAt: 'not-a-date',
        expectedMembers: 9,
        host: {
          nickname: 'a',
          pin: '12ab',
        },
      })
      .expect(400);

    expect(res.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: '입력값이 올바르지 않습니다.',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'spaceName' }),
        expect.objectContaining({ field: 'scheduledAt' }),
        expect.objectContaining({ field: 'expectedMembers' }),
        expect.objectContaining({ field: 'host.nickname' }),
        expect.objectContaining({ field: 'host.pin' }),
      ]),
    });
  });

  it('POST /api/spaces 도중 예외가 발생하면 공간·프로필·모임이 모두 롤백된다', async () => {
    const uniqueName = '롤백검증모임';
    const sessionService = app.get(SessionService);
    vi.spyOn(sessionService, 'createSessionForProfile').mockRejectedValueOnce(
      new Error('forced session failure'),
    );

    await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: uniqueName,
        scheduledAt: '2026-12-21T19:00:00.000Z',
        expectedMembers: 3,
        host: {
          nickname: '윤하',
          pin: '1234',
        },
      })
      .expect(500);

    const remainingSpace = await prisma.space.findFirst({
      where: { name: uniqueName },
    });
    expect(remainingSpace).toBeNull();
  });

  it('GET /api/spaces/:roomId는 초대장 정보와 상태를 반환하고, 없는 UUID면 404, 잘못된 UUID면 400을 반환한다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '주말모임',
        scheduledAt: '2026-12-22T12:00:00.000Z',
        expectedMembers: 5,
        host: {
          nickname: '이윤하',
          pin: '4321',
        },
      })
      .expect(201);

    const { spaceId, meeting } = createRes.body as {
      spaceId: string;
      meeting: { id: string };
    };
    createdSpaceIds.push(spaceId);

    const infoRes = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceId}`)
      .expect(200);

    expect(infoRes.body).toEqual({
      spaceId,
      spaceName: '주말모임',
      hostNickname: '이윤하',
      meeting: {
        id: meeting.id,
        name: '주말모임',
        scheduledAt: '2026-12-22T12:00:00.000Z',
        expectedMembers: 5,
        currentMembers: 1,
        isFull: false,
        status: 'COLLECTING',
      },
    });

    const notFoundRes = await request(app.getHttpServer())
      .get('/api/spaces/00000000-0000-4000-8000-000000000000')
      .expect(404);
    expect(notFoundRes.body).toEqual({
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    });

    const badParamRes = await request(app.getHttpServer())
      .get('/api/spaces/not-a-uuid')
      .expect(400);
    expect(badParamRes.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: '입력값이 올바르지 않습니다.',
      details: expect.any(Array),
    });
  });

  it('GET /api/me는 유효한 세션 쿠키로 내 프로필·모임 상태를 반환하고, 무효·만료·미전달 시 401과 함께 쿠키를 삭제한다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '성수카페',
        scheduledAt: '2026-12-23T15:00:00.000Z',
        expectedMembers: 3,
        host: {
          nickname: '윤하',
          pin: '9999',
          photoUrl: 'https://example.com/avatar.png',
        },
      })
      .expect(201);

    const { spaceId, meeting, profile } = createRes.body as {
      spaceId: string;
      meeting: { id: string };
      profile: { id: string };
    };
    createdSpaceIds.push(spaceId);
    const { rawToken } = extractSessionCookie(createRes.headers['set-cookie']);

    const meRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`swyp_session=${rawToken}`])
      .expect(200);

    expect(meRes.body).toEqual({
      profile: {
        id: profile.id,
        spaceId,
        nickname: '윤하',
        photoUrl: 'https://example.com/avatar.png',
        isHost: true,
        joinedAt: expect.any(String),
      },
      space: {
        id: spaceId,
        name: '성수카페',
      },
      meeting: {
        id: meeting.id,
        name: '성수카페',
        scheduledAt: '2026-12-23T15:00:00.000Z',
        expectedMembers: 3,
        currentMembers: 1,
        status: 'COLLECTING',
        myInput: {
          startingPointCompleted: false,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
      },
    });
    expect(JSON.stringify(meRes.body)).not.toContain('pinHash');
    expect(JSON.stringify(meRes.body)).not.toContain('tokenHash');

    const touchedSession = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(rawToken) },
    });
    expect(touchedSession.lastSeenAt).not.toBeNull();

    // 만료된 세션 테스트
    await prisma.session.update({
      where: { id: touchedSession.id },
      data: { expiresAt: new Date(Date.now() - 10_000) },
    });

    const expiredRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`swyp_session=${rawToken}`])
      .expect(401);
    expect(expiredRes.body).toEqual({
      code: 'UNAUTHENTICATED',
      message: '세션이 만료되었거나 유효하지 않습니다.',
    });
    const clearedHeaders = expiredRes.headers['set-cookie'];
    expect(JSON.stringify(clearedHeaders)).toContain('swyp_session=;');

    // 쿠키 없음
    await request(app.getHttpServer()).get('/api/me').expect(401);
  });

  it('GET /api/me 도중 세션이 삭제되더라도 500 대신 401을 반환하고 쿠키를 삭제한다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '동시삭제모임',
        scheduledAt: '2026-12-23T15:00:00.000Z',
        expectedMembers: 3,
        host: {
          nickname: '윤하',
          pin: '9999',
        },
      })
      .expect(201);

    createdSpaceIds.push((createRes.body as { spaceId: string }).spaceId);
    const { rawToken } = extractSessionCookie(createRes.headers['set-cookie']);

    const sessionRepository = app.get(SessionRepository);
    const originalFind =
      sessionRepository.findByTokenHash.bind(sessionRepository);
    vi.spyOn(sessionRepository, 'findByTokenHash').mockImplementationOnce(
      async (tokenHash: string) => {
        const found = await originalFind(tokenHash);
        if (found) {
          await prisma.session.deleteMany({ where: { id: found.sessionId } });
        }
        return found;
      },
    );

    const raceRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`swyp_session=${rawToken}`])
      .expect(401);

    expect(raceRes.body).toEqual({
      code: 'UNAUTHENTICATED',
      message: '세션이 만료되었거나 유효하지 않습니다.',
    });
    expect(JSON.stringify(raceRes.headers['set-cookie'])).toContain(
      'swyp_session=;',
    );
  });

  it('POST /api/spaces는 프록시 뒤에서 클라이언트 IP별로 분당 10회를 초과하면 429 TOO_MANY_REQUESTS를 반환한다', async () => {
    for (let i = 0; i < 10; i += 1) {
      await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', '203.0.113.50')
        .send({})
        .expect(400);
    }

    const blockedRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .set('X-Forwarded-For', '203.0.113.50')
      .send({})
      .expect(429);

    expect(blockedRes.body).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    });
    expect(Number(blockedRes.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(blockedRes.headers['x-ratelimit-limit']).toBe('10');
    expect(blockedRes.headers['x-ratelimit-remaining']).toBe('0');

    // 다른 클라이언트 IP는 별도 버킷으로 계속 허용돼야 한다.
    await request(app.getHttpServer())
      .post('/api/spaces')
      .set('X-Forwarded-For', '203.0.113.51')
      .send({})
      .expect(400);
  });

  it('Swagger(/api/docs-json)에 spaces와 me 경로가 포함된다', async () => {
    const docsRes = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (docsRes.body as { paths: Record<string, unknown> }).paths;
    expect(paths['/api/spaces']).toBeDefined();
    expect(paths['/api/spaces/{roomId}']).toBeDefined();
    expect(paths['/api/me']).toBeDefined();
  });
});
