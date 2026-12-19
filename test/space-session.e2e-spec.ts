import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { PinAttemptLimiter } from './../src/modules/auth/pin-attempt.limiter.js';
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
  const sessionHeader = headers.find((h) => h.startsWith('moit_session='));
  expect(sessionHeader).toBeDefined();
  const match = /^moit_session=([^;]+)/.exec(sessionHeader ?? '');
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
  let pinAttemptLimiter: PinAttemptLimiter;
  const createdSpaceIds: string[] = [];

  async function clearSpaceCreateRateLimit(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    pinAttemptLimiter.clearMemoryBuckets();
    if (redis.configured) {
      const dynamicKeys = await redis.keys('pinattempt:*');
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        'ratelimit:space-create:203.0.113.50',
        'ratelimit:space-create:203.0.113.51',
        'ratelimit:space-info:127.0.0.1',
        'ratelimit:space-info:::1',
        'ratelimit:space-profiles-list:127.0.0.1',
        'ratelimit:space-profiles-list:::1',
        'ratelimit:space-join:127.0.0.1',
        'ratelimit:space-join:::1',
        'ratelimit:space-login:127.0.0.1',
        'ratelimit:space-login:::1',
        'ratelimit:space-login:203.0.113.60',
        ...dynamicKeys,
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
    pinAttemptLimiter = moduleRef.get(PinAttemptLimiter);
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

  it.each([
    ['COLLECTING', false],
    ['VOTING', false],
    ['VOTE_CLOSED', true],
    ['CONFIRMED', true],
    ['ENDED', true],
  ] as const)(
    '초대장과 /api/me는 status=%s일 때 isVotingCompleted=%s와 투표·확정 시각을 직렬화한다',
    async (status, isVotingCompleted) => {
      const createRes = await request(app.getHttpServer())
        .post('/api/spaces')
        .send({
          spaceName: '투표라우팅',
          scheduledAt: '2099-12-20T18:30:00.000Z',
          expectedMembers: 3,
          host: { nickname: '윤하', pin: '2580', photoUrl: null },
        })
        .expect(201);
      const { spaceId, meeting } = createRes.body as {
        spaceId: string;
        meeting: { id: string };
      };
      createdSpaceIds.push(spaceId);
      const { header } = extractSessionCookie(createRes.headers['set-cookie']);

      const at = new Date('2026-12-11T09:00:00.000Z');
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: {
          status,
          votingStartedAt: at,
          votingEndsAt: at,
          votingEndedAt: isVotingCompleted ? at : null,
          confirmedAt: status === 'CONFIRMED' || status === 'ENDED' ? at : null,
        },
      });

      const expected = {
        isVotingCompleted,
        votingStartedAt: at.toISOString(),
        votingEndsAt: at.toISOString(),
        votingEndedAt: isVotingCompleted ? at.toISOString() : null,
        confirmedAt:
          status === 'CONFIRMED' || status === 'ENDED'
            ? at.toISOString()
            : null,
      };

      const infoRes = await request(app.getHttpServer())
        .get(`/api/spaces/${spaceId}`)
        .expect(200);
      expect(infoRes.body).toMatchObject({ meeting: { status, ...expected } });

      const meRes = await request(app.getHttpServer())
        .get('/api/me')
        .set('Cookie', header)
        .expect(200);
      expect(meRes.body).toMatchObject({ meeting: { status, ...expected } });
    },
  );

  it('POST /api/spaces는 공간·모임장·초기 모임·세션을 생성하고 정확한 DTO와 쿠키를 반환한다', async () => {
    const scheduledAt = '2099-12-20T18:30:00.000Z';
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
        createdAt: expect.any(String),
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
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

    const pastRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '과거일시',
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        expectedMembers: 4,
        host: { nickname: '윤하', pin: '2580' },
      })
      .expect(400);

    expect(pastRes.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: '입력값이 올바르지 않습니다.',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'scheduledAt' }),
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
        scheduledAt: '2099-12-21T19:00:00.000Z',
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
        scheduledAt: '2099-12-22T12:00:00.000Z',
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
        scheduledAt: '2099-12-22T12:00:00.000Z',
        expectedMembers: 5,
        currentMembers: 1,
        isFull: false,
        status: 'COLLECTING',
        createdAt: expect.any(String),
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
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
        scheduledAt: '2099-12-23T15:00:00.000Z',
        expectedMembers: 3,
        host: {
          nickname: '윤하',
          pin: '9999',
          photoUrl:
            'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/11111111-1111-4111-8111-111111111111.png',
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
      .set('Cookie', [`moit_session=${rawToken}`])
      .expect(200);

    expect(meRes.body).toEqual({
      profile: {
        id: profile.id,
        spaceId,
        nickname: '윤하',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/11111111-1111-4111-8111-111111111111.png',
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
        scheduledAt: '2099-12-23T15:00:00.000Z',
        expectedMembers: 3,
        currentMembers: 1,
        status: 'COLLECTING',
        createdAt: expect.any(String),
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
        myInput: {
          startingPointCompleted: false,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
        myVoteCompleted: false,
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
      .set('Cookie', [`moit_session=${rawToken}`])
      .expect(401);
    expect(expiredRes.body).toEqual({
      code: 'UNAUTHENTICATED',
      message: '세션이 만료되었거나 유효하지 않습니다.',
    });
    const clearedHeaders = expiredRes.headers['set-cookie'];
    expect(JSON.stringify(clearedHeaders)).toContain('moit_session=;');

    // 쿠키 없음
    await request(app.getHttpServer()).get('/api/me').expect(401);
  });

  it('GET /api/me 도중 세션이 삭제되더라도 500 대신 401을 반환하고 쿠키를 삭제한다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '동시삭제모임',
        scheduledAt: '2099-12-23T15:00:00.000Z',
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
      .set('Cookie', [`moit_session=${rawToken}`])
      .expect(401);

    expect(raceRes.body).toEqual({
      code: 'UNAUTHENTICATED',
      message: '세션이 만료되었거나 유효하지 않습니다.',
    });
    expect(JSON.stringify(raceRes.headers['set-cookie'])).toContain(
      'moit_session=;',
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

  it('GET/POST /api/spaces/:roomId/profiles는 재입장 목록·신규 참가·모든 모임 상태 참가·닉네임 중복·동시성 8명 정원을 지킨다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '홍대모임',
        scheduledAt: '2099-12-25T18:00:00.000Z',
        expectedMembers: 4,
        host: {
          nickname: '윤하',
          pin: '1111',
        },
      })
      .expect(201);

    const { spaceId, meeting } = createRes.body as {
      spaceId: string;
      meeting: { id: string };
    };
    createdSpaceIds.push(spaceId);

    // 닉네임 중복 시 409 NICKNAME_TAKEN
    const dupRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({ nickname: '윤하', pin: '2222' })
      .expect(409);
    expect(dupRes.body).toEqual({
      code: 'NICKNAME_TAKEN',
      message: '이미 사용 중인 닉네임입니다.',
    });

    // VOTING 상태 전환 후에도 신규 참가 허용
    await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: 'VOTING' },
    });

    const joinRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({
        nickname: '수현',
        pin: '2222',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/22222222-2222-4222-8222-222222222222.png',
      })
      .expect(201);

    expect(joinRes.body).toMatchObject({
      spaceId,
      meeting: { currentMembers: 2, status: 'VOTING' },
      profile: {
        nickname: '수현',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/22222222-2222-4222-8222-222222222222.png',
        isHost: false,
      },
    });
    expect(JSON.stringify(joinRes.body)).not.toContain('pinHash');
    extractSessionCookie(joinRes.headers['set-cookie']);

    // 프로필 목록 조회 검증 (pinHash 미포함)
    const listRes = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceId}/profiles`)
      .expect(200);
    expect(listRes.body).toEqual({
      spaceId,
      profiles: [
        expect.objectContaining({ nickname: '윤하', isHost: true }),
        expect.objectContaining({ nickname: '수현', isHost: false }),
      ],
    });
    expect(JSON.stringify(listRes.body)).not.toContain('pinHash');

    // VOTE_CLOSED / CONFIRMED / ENDED 상태에서도 정원(8명) 미만이면 신규 참가 허용
    for (const [idx, status] of (
      ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'] as const
    ).entries()) {
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: { status },
      });
      const lateJoinRes = await request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .send({ nickname: `후발${idx + 1}`, pin: '1234' })
        .expect(201);
      expect(lateJoinRes.body).toMatchObject({
        spaceId,
        meeting: {
          currentMembers: 3 + idx,
          status,
          isVotingCompleted: true,
        },
        profile: { nickname: `후발${idx + 1}`, isHost: false },
      });
    }

    // 7명까지 채운 뒤 3건 동시 참가 요청 시 정확히 1명만 성공하고 2명은 409 SPACE_FULL
    for (let i = 6; i <= 7; i += 1) {
      await request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .send({ nickname: `멤버${i}`, pin: '1234' })
        .expect(201);
    }

    const concurrent = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .send({ nickname: '동시A', pin: '1234' }),
      request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .send({ nickname: '동시B', pin: '1234' }),
      request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .send({ nickname: '동시C', pin: '1234' }),
    ]);

    const statuses = concurrent.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409]);

    const countInDb = await prisma.profile.count({ where: { spaceId } });
    expect(countInDb).toBe(8);

    // 8명 정원 도달 후에는 CONFIRMED 상태에서도 409 SPACE_FULL 반환
    await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: 'CONFIRMED' },
    });
    const fullRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({ nickname: '지각자', pin: '1234' })
      .expect(409);
    expect(fullRes.body).toEqual({
      code: 'SPACE_FULL',
      message: '모임 인원이 가득 찼습니다.',
    });
  });

  it('POST /api/spaces/:roomId/session은 만석·확정 상태에서도 재입장을 허용하고, 5회 실패 시 429로 잠그며 DELETE /api/session은 세션을 폐기한다', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '재입장방',
        scheduledAt: '2099-12-26T18:00:00.000Z',
        expectedMembers: 2,
        host: {
          nickname: '모임장',
          pin: '7777',
        },
      })
      .expect(201);

    const { spaceId, meeting, profile } = createRes.body as {
      spaceId: string;
      meeting: { id: string };
      profile: { id: string };
    };
    createdSpaceIds.push(spaceId);
    const { rawToken: hostToken } = extractSessionCookie(
      createRes.headers['set-cookie'],
    );

    await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: 'CONFIRMED' },
    });

    // 동시 8건 틀린 PIN 요청을 보내도 5건까지만 401로 처리되고 나머지 3건은 429로 즉시 차단된다
    const parallelFails = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(app.getHttpServer())
          .post(`/api/spaces/${spaceId}/session`)
          .set('X-Forwarded-For', `203.0.113.${60 + idx}`)
          .send({ profileId: profile.id, pin: '0000' }),
      ),
    );
    const parallelStatuses = parallelFails.map((r) => r.status);
    expect(parallelStatuses.filter((s) => s === 401)).toHaveLength(5);
    expect(parallelStatuses.filter((s) => s === 429)).toHaveLength(3);

    // 이후 추가 시도도 429 PIN_ATTEMPTS_EXCEEDED + Retry-After로 차단된다
    const lockedRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/session`)
      .set('X-Forwarded-For', '203.0.113.60')
      .send({ profileId: profile.id, pin: '7777' })
      .expect(429);
    expect(lockedRes.body).toEqual({
      code: 'PIN_ATTEMPTS_EXCEEDED',
      message: 'PIN 입력 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.',
    });
    expect(Number(lockedRes.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // 잠금 해제 후 올바른 PIN으로 재입장 시 기존 쿠키 세션 폐기 및 새 세션 발급
    await pinAttemptLimiter.clearFailures(spaceId, profile.id);

    const loginRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/session`)
      .set('Cookie', [`moit_session=${hostToken}`])
      .set('X-Forwarded-For', '203.0.113.60')
      .send({ profileId: profile.id, pin: '7777' })
      .expect(200);

    expect(
      (
        loginRes.body as {
          meeting: {
            myInput: {
              startingPointCompleted: boolean;
              tasteCompleted: boolean;
              placeProposalCompleted: boolean;
            };
            myVoteCompleted: boolean;
          };
        }
      ).meeting,
    ).toMatchObject({
      myInput: {
        startingPointCompleted: false,
        tasteCompleted: false,
        placeProposalCompleted: false,
      },
      myVoteCompleted: false,
    });

    const { rawToken: newToken } = extractSessionCookie(
      loginRes.headers['set-cookie'],
    );
    expect(newToken).not.toBe(hostToken);

    // 입력 완료 상태에서는 재입장 응답 meeting.myInput 3개 필드가 모두 true로 내려온다
    await prisma.meetingParticipantInput.create({
      data: {
        spaceId,
        meetingId: meeting.id,
        profileId: profile.id,
        startingPointName: '강남역',
        startingPointAddress: '서울 강남구 강남대로 396',
        startingPointLat: 37.4979,
        startingPointLng: 127.0276,
        startingPointCompletedAt: new Date('2026-12-08T01:00:00.000Z'),
        tastes: ['맛집', '카페', '야경'],
        tasteCompletedAt: new Date('2026-12-08T01:01:00.000Z'),
        placeProposalSkipped: true,
        placeProposalCompletedAt: new Date('2026-12-08T01:02:00.000Z'),
      },
    });
    const completedLoginRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/session`)
      .set('Cookie', [`moit_session=${newToken}`])
      .set('X-Forwarded-For', '203.0.113.60')
      .send({ profileId: profile.id, pin: '7777' })
      .expect(200);

    expect(
      (
        completedLoginRes.body as {
          meeting: {
            myInput: {
              startingPointCompleted: boolean;
              tasteCompleted: boolean;
              placeProposalCompleted: boolean;
            };
            myVoteCompleted: boolean;
          };
        }
      ).meeting,
    ).toMatchObject({
      myInput: {
        startingPointCompleted: true,
        tasteCompleted: true,
        placeProposalCompleted: true,
      },
      myVoteCompleted: false,
    });

    const { rawToken: latestToken } = extractSessionCookie(
      completedLoginRes.headers['set-cookie'],
    );

    // 투표 제출(meetingBallot) 완료 후에는 VOTING 상태에서도 재입장 및 /api/me에 myVoteCompleted: true가 반환된다
    const ballotCandidate = await prisma.placeCandidate.create({
      data: {
        meetingId: meeting.id,
        sourceType: 'USER',
        name: '강남역 스타벅스',
        address: '서울 강남구 강남대로 390',
        latitude: 37.4979,
        longitude: 127.0276,
      },
    });
    await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: 'VOTING' },
    });
    await prisma.meetingBallot.create({
      data: {
        spaceId,
        meetingId: meeting.id,
        profileId: profile.id,
        candidateIds: [ballotCandidate.id],
        submittedAt: new Date('2026-12-08T02:00:00.000Z'),
      },
    });

    const votedMeRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${latestToken}`])
      .expect(200);
    expect(votedMeRes.body).toMatchObject({
      meeting: {
        status: 'VOTING',
        isVotingCompleted: false,
        myVoteCompleted: true,
      },
    });

    const votedLoginRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/session`)
      .set('Cookie', [`moit_session=${latestToken}`])
      .set('X-Forwarded-For', '203.0.113.60')
      .send({ profileId: profile.id, pin: '7777' })
      .expect(200);
    expect(votedLoginRes.body).toMatchObject({
      meeting: {
        status: 'VOTING',
        isVotingCompleted: false,
        myVoteCompleted: true,
      },
    });
    const { rawToken: votedToken } = extractSessionCookie(
      votedLoginRes.headers['set-cookie'],
    );

    // 기존 세션 토큰은 폐기됨
    await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${hostToken}`])
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${newToken}`])
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${latestToken}`])
      .expect(401);

    // 새 세션으로 /api/me 성공
    await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${votedToken}`])
      .expect(200);

    // DELETE /api/session 로그아웃 -> 204 + 쿠키 삭제 + 이후 /api/me 401
    const logoutRes = await request(app.getHttpServer())
      .delete('/api/session')
      .set('Cookie', [`moit_session=${votedToken}`])
      .expect(204);
    expect(JSON.stringify(logoutRes.headers['set-cookie'])).toContain(
      'moit_session=;',
    );

    await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', [`moit_session=${latestToken}`])
      .expect(401);

    // 쿠키 없이 호출해도 204 멱등 응답
    await request(app.getHttpServer()).delete('/api/session').expect(204);
  });

  it('Swagger(/api/docs-json)에 spaces와 session, me 경로가 포함된다', async () => {
    const docsRes = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (docsRes.body as { paths: Record<string, unknown> }).paths;
    expect(paths['/api/spaces']).toBeDefined();
    expect(paths['/api/spaces/{roomId}']).toBeDefined();
    expect(paths['/api/spaces/{roomId}/profiles']).toBeDefined();
    expect(paths['/api/spaces/{roomId}/session']).toBeDefined();
    expect(paths['/api/session']).toBeDefined();
    expect(paths['/api/me']).toBeDefined();
  });
});
