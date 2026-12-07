import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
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

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

describe.skipIf(!isLocalDb)('Space History API (e2e)', () => {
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
        'ratelimit:space-history-get:127.0.0.1',
        'ratelimit:space-history-get:::1',
      );
    }
  }

  async function createSpaceAsHost(nickname = '모임장') {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '강남번개',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 3,
        host: {
          nickname,
          pin: '1234',
        },
      })
      .expect(201);

    const body = res.body as {
      spaceId: string;
      meeting: { id: string };
      profile: { id: string };
    };
    createdSpaceIds.push(body.spaceId);
    return {
      spaceId: body.spaceId,
      meetingId: body.meeting.id,
      profileId: body.profile.id,
      cookie: extractSessionHeader(res.headers['set-cookie']),
    };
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
      .get(`/api/spaces/${spaceA.spaceId}/history`)
      .expect(401);
    expect(unauth.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const invalidRoom = await request(app.getHttpServer())
      .get('/api/spaces/not-a-uuid/history')
      .set('Cookie', spaceA.cookie)
      .expect(400);
    expect(invalidRoom.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const crossSpace = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/history`)
      .set('Cookie', spaceB.cookie)
      .expect(403);
    expect(crossSpace.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });
  });

  it('종료(ENDED) 전 모임만 있으면 CONFIRMED 포함 빈 배열을 200 OK로 반환한다', async () => {
    const spaceA = await createSpaceAsHost('방장A');

    const beforeConfirm = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/history`)
      .set('Cookie', spaceA.cookie)
      .expect(200);
    expect(beforeConfirm.body).toEqual({
      spaceId: spaceA.spaceId,
      items: [],
    });

    await prisma.meeting.update({
      where: { id: spaceA.meetingId },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        confirmedPlaceName: '서울숲',
        confirmedPlaceAddress: '서울 성동구 뚝섬로 273',
        confirmedPlaceLat: 37.5444,
        confirmedPlaceLng: 127.0374,
      },
    });

    const whileConfirmed = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/history`)
      .set('Cookie', spaceA.cookie)
      .expect(200);
    expect(whileConfirmed.body).toEqual({
      spaceId: spaceA.spaceId,
      items: [],
    });
  });

  it('최근 1년 이내 ENDED·장소확정 모임만 최신순으로 반환하고 후발 합류 모임원도 공간 이력을 볼 수 있다(방식 A)', async () => {
    const spaceA = await createSpaceAsHost('방장A');
    const spaceB = await createSpaceAsHost('방장B');

    // spaceA 진행 중인 4회차 모임은 이력에 포함되지 않으며 새 모임원 합류를 허용한다(COLLECTING).
    // 과거 회차들은 createdAt도 과거 시점으로 시드해 최신 진행 중 모임이 COLLECTING으로 유지되게 한다.
    const recentNewer = await prisma.meeting.create({
      data: {
        spaceId: spaceA.spaceId,
        name: '우리우정뽀레버',
        scheduledAt: daysAgo(10),
        expectedMembers: 3,
        status: 'ENDED',
        confirmedAt: daysAgo(11),
        endedAt: daysAgo(9),
        createdAt: daysAgo(12),
        confirmedPlaceName: '서울숲',
        confirmedPlaceAddress: '서울 성동구 뚝섬로 273',
        confirmedPlaceLat: 37.5444,
        confirmedPlaceLng: 127.0374,
      },
    });

    const recentOlder = await prisma.meeting.create({
      data: {
        spaceId: spaceA.spaceId,
        name: '번개파워 오이쉬',
        scheduledAt: daysAgo(60),
        expectedMembers: 4,
        status: 'ENDED',
        confirmedAt: daysAgo(61),
        endedAt: daysAgo(59),
        createdAt: daysAgo(62),
        confirmedPlaceName: '명동역',
        confirmedPlaceAddress: '서울 중구 퇴계로 126',
        confirmedPlaceLat: 37.5609,
        confirmedPlaceLng: 126.9863,
      },
    });

    // participantCount 집계 검증: recentNewer에 입력 1건, recentOlder에 입력 0건
    await prisma.meetingParticipantInput.create({
      data: {
        spaceId: spaceA.spaceId,
        meetingId: recentNewer.id,
        profileId: spaceA.profileId,
        startingPointName: '강남역',
        startingPointAddress: '서울 강남구 강남대로 396',
        startingPointLat: 37.4979,
        startingPointLng: 127.0276,
        startingPointCompletedAt: daysAgo(12),
        tastes: ['맛집', '카페', '야경'],
        tasteCompletedAt: daysAgo(12),
        placeProposalSkipped: true,
        placeProposalCompletedAt: daysAgo(12),
      },
    });

    // 1년(400일) 초과 종료 모임 -> 제외
    await prisma.meeting.create({
      data: {
        spaceId: spaceA.spaceId,
        name: '작년모임',
        scheduledAt: daysAgo(405),
        expectedMembers: 3,
        status: 'ENDED',
        endedAt: daysAgo(400),
        createdAt: daysAgo(407),
        confirmedPlaceName: '여의도',
        confirmedPlaceAddress: '서울 영등포구',
        confirmedPlaceLat: 37.5216,
        confirmedPlaceLng: 126.9242,
      },
    });

    // 확정 장소 없는 ENDED 모임 -> 제외
    await prisma.meeting.create({
      data: {
        spaceId: spaceA.spaceId,
        name: '장소미정종료',
        scheduledAt: daysAgo(5),
        expectedMembers: 3,
        status: 'ENDED',
        endedAt: daysAgo(4),
        createdAt: daysAgo(6),
      },
    });

    // 타 스페이스 ENDED 모임 -> 제외
    await prisma.meeting.create({
      data: {
        spaceId: spaceB.spaceId,
        name: '남의모임',
        scheduledAt: daysAgo(3),
        expectedMembers: 2,
        status: 'ENDED',
        endedAt: daysAgo(2),
        createdAt: daysAgo(4),
        confirmedPlaceName: '잠실',
        confirmedPlaceAddress: '서울 송파구',
        confirmedPlaceLat: 37.5133,
        confirmedPlaceLng: 127.1001,
      },
    });

    // 종료 모임들 이후에 새로 참가한 후발 모임원(방식 A 검증)
    const lateJoinRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/profiles`)
      .send({ nickname: '후발멤버', pin: '5678' })
      .expect(201);
    const lateMemberCookie = extractSessionHeader(
      lateJoinRes.headers['set-cookie'],
    );

    const historyRes = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/history`)
      .set('Cookie', lateMemberCookie)
      .expect(200);

    expect(historyRes.body).toEqual({
      spaceId: spaceA.spaceId,
      items: [
        {
          meetingId: recentNewer.id,
          name: '우리우정뽀레버',
          scheduledAt: recentNewer.scheduledAt.toISOString(),
          endedAt: recentNewer.endedAt?.toISOString(),
          expectedMembers: 3,
          participantCount: 1,
          confirmedPlace: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
        },
        {
          meetingId: recentOlder.id,
          name: '번개파워 오이쉬',
          scheduledAt: recentOlder.scheduledAt.toISOString(),
          endedAt: recentOlder.endedAt?.toISOString(),
          expectedMembers: 4,
          participantCount: 0,
          confirmedPlace: {
            name: '명동역',
            address: '서울 중구 퇴계로 126',
            latitude: 37.5609,
            longitude: 126.9863,
          },
        },
      ],
    });
  });

  it('Swagger 문서에 GET /api/spaces/{roomId}/history 경로가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (res.body as { paths?: Record<string, unknown> }).paths;
    const endpoint = paths?.['/api/spaces/{roomId}/history'] as
      Record<string, unknown> | undefined;
    expect(endpoint?.get).toBeDefined();
  });
});
