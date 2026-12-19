import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

function extractSessionCookie(setCookieHeader: unknown): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter((v): v is string => typeof v === 'string')
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];
  const sessionHeader = headers.find((h) => h.startsWith('moit_session='));
  expect(sessionHeader).toBeDefined();
  const match = /^moit_session=([^;]+)/.exec(sessionHeader ?? '');
  expect(match?.[1]).toBeTruthy();
  return `moit_session=${match?.[1] ?? ''}`;
}

interface CreatedSpaceBody {
  spaceId: string;
  spaceName: string;
  meeting: {
    id: string;
    name: string;
    scheduledAt: string;
    expectedMembers: number;
    currentMembers: number;
    status: string;
  };
  profile: {
    id: string;
  };
}

describe.skipIf(!isLocalDb)('새 모임(회차) 추가 E2E (POST /meetings)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app, { swagger: { user: '', password: '', nodeEnv: 'test' } });
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
    rateLimitGuard = moduleRef.get(RateLimitGuard);
  });

  afterEach(async () => {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      const keys = await redis.keys('ratelimit:*');
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    }
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds.splice(0) } },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  async function createHostSpace(expectedMembers = 4) {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .set('X-Forwarded-For', '203.0.113.81')
      .send({
        spaceName: '돼지꿀꿀모여라',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers,
        host: { nickname: '방장', pin: '0123' },
      })
      .expect(201);

    const body = res.body as CreatedSpaceBody;
    createdSpaceIds.push(body.spaceId);
    return {
      ...body,
      cookie: extractSessionCookie(res.headers['set-cookie']),
    };
  }

  it('미인증(401), 타 공간(403), 일반 모임원(403), 잘못된 입력(400), 진행 중(409) 요청을 차단한다', async () => {
    const spaceA = await createHostSpace();
    const spaceB = await createHostSpace();

    const memberJoinRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/profiles`)
      .set('X-Forwarded-For', '203.0.113.81')
      .send({ nickname: '멤버1', pin: '1111' })
      .expect(201);
    const memberCookie = extractSessionCookie(
      memberJoinRes.headers['set-cookie'],
    );

    await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.81')
      .send({
        meetingName: '신년번개',
        scheduledAt: '2099-01-02T10:00:00+09:00',
      })
      .expect(401);

    const crossSpaceRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.81')
      .set('Cookie', spaceB.cookie)
      .send({
        meetingName: '신년번개',
        scheduledAt: '2099-01-02T10:00:00+09:00',
      })
      .expect(403);
    expect(crossSpaceRes.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });

    const nonHostRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.81')
      .set('Cookie', memberCookie)
      .send({
        meetingName: '신년번개',
        scheduledAt: '2099-01-02T10:00:00+09:00',
      })
      .expect(403);
    expect(nonHostRes.body).toMatchObject({ code: 'HOST_ONLY_ACTION' });

    const invalidRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.81')
      .set('Cookie', spaceA.cookie)
      .send({
        meetingName: '가',
        scheduledAt: '2099-01-02T10:00:00',
      })
      .expect(400);
    expect(invalidRes.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const pastRes = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.81')
      .set('Cookie', spaceA.cookie)
      .send({
        meetingName: '지난모임',
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      })
      .expect(400);
    expect(pastRes.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'scheduledAt' }),
      ]),
    });

    for (const status of ['COLLECTING', 'VOTING', 'VOTE_CLOSED'] as const) {
      await prisma.meeting.update({
        where: { id: spaceA.meeting.id },
        data: { status },
      });
      const conflictRes = await request(app.getHttpServer())
        .post(`/api/spaces/${spaceA.spaceId}/meetings`)
        .set('X-Forwarded-For', '203.0.113.81')
        .set('Cookie', spaceA.cookie)
        .send({
          meetingName: '신년번개',
          scheduledAt: '2099-01-02T10:00:00+09:00',
        })
        .expect(409);
      expect(conflictRes.body).toMatchObject({
        code: 'MEETING_ALREADY_IN_PROGRESS',
      });
    }
  });

  it('ENDED·CONFIRMED 후 새 모임을 추가하면 최신 회차가 교체되고 히스토리는 보존되며 동시 요청은 1건만 성공한다', async () => {
    const space = await createHostSpace(4);

    // 멤버 1명 추가 + 1회차 입력 완료 후 ENDED + 확정 장소 기록
    await request(app.getHttpServer())
      .post(`/api/spaces/${space.spaceId}/profiles`)
      .set('X-Forwarded-For', '203.0.113.82')
      .send({ nickname: '멤버1', pin: '1111' })
      .expect(201);

    await prisma.meetingParticipantInput.create({
      data: {
        spaceId: space.spaceId,
        meetingId: space.meeting.id,
        profileId: space.profile.id,
        startingPointName: '강남역',
        startingPointAddress: '서울 강남구 강남대로 396',
        startingPointLat: 37.4979,
        startingPointLng: 127.0276,
        startingPointCompletedAt: new Date('2026-12-08T01:00:00.000Z'),
        tastes: ['맛집'],
        tasteCompletedAt: new Date('2026-12-08T01:01:00.000Z'),
        placeProposalSkipped: true,
        placeProposalCompletedAt: new Date('2026-12-08T01:02:00.000Z'),
      },
    });

    await prisma.meeting.update({
      where: { id: space.meeting.id },
      data: {
        status: 'ENDED',
        endedAt: new Date('2026-12-21T00:00:00.000Z'),
        confirmedAt: new Date('2026-12-19T12:00:00.000Z'),
        confirmedPlaceName: '서울숲',
        confirmedPlaceAddress: '서울 성동구 뚝섬로 273',
        confirmedPlaceLat: 37.5444,
        confirmedPlaceLng: 127.0374,
      },
    });

    // 동시 새 모임 생성 요청: 1건은 201, 나머지 1건은 409 MEETING_ALREADY_IN_PROGRESS
    const [race1, race2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/spaces/${space.spaceId}/meetings`)
        .set('X-Forwarded-For', '203.0.113.82')
        .set('Cookie', space.cookie)
        .send({
          meetingName: '신년번개',
          scheduledAt: '2099-01-02T10:00:00+09:00',
        }),
      request(app.getHttpServer())
        .post(`/api/spaces/${space.spaceId}/meetings`)
        .set('X-Forwarded-For', '203.0.113.82')
        .set('Cookie', space.cookie)
        .send({
          meetingName: '설날번개',
          scheduledAt: '2099-02-02T10:00:00+09:00',
        }),
    ]);

    const statuses = [race1.status, race2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const createdRes = race1.status === 201 ? race1 : race2;
    const conflictRes = race1.status === 409 ? race1 : race2;
    expect(conflictRes.body).toMatchObject({
      code: 'MEETING_ALREADY_IN_PROGRESS',
    });

    const createdMeetingId = (createdRes.body as { meeting: { id: string } })
      .meeting.id;
    expect(createdMeetingId).not.toBe(space.meeting.id);
    expect(createdRes.body).toMatchObject({
      spaceId: space.spaceId,
      spaceName: '돼지꿀꿀모여라',
      meeting: {
        id: createdMeetingId,
        expectedMembers: 4,
        currentMembers: 2,
        status: 'COLLECTING',
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
      },
    });

    // GET /api/me와 GET /api/spaces/:roomId/my-input은 새 회차(미입력 상태)를 가리킨다.
    const meRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('X-Forwarded-For', '203.0.113.82')
      .set('Cookie', space.cookie)
      .expect(200);
    expect(meRes.body).toMatchObject({
      meeting: {
        id: createdMeetingId,
        status: 'COLLECTING',
        myInput: {
          startingPointCompleted: false,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
      },
    });

    const myInputRes = await request(app.getHttpServer())
      .get(`/api/spaces/${space.spaceId}/my-input`)
      .set('X-Forwarded-For', '203.0.113.82')
      .set('Cookie', space.cookie)
      .expect(200);
    expect(myInputRes.body).toMatchObject({
      meetingId: createdMeetingId,
      startingPoint: null,
      tastes: [],
      proposedPlace: null,
    });

    // 지난 ENDED 회차는 히스토리에 그대로 남아 있다.
    const historyRes = await request(app.getHttpServer())
      .get(`/api/spaces/${space.spaceId}/history`)
      .set('X-Forwarded-For', '203.0.113.82')
      .set('Cookie', space.cookie)
      .expect(200);
    expect(historyRes.body.items).toHaveLength(1);
    expect(historyRes.body.items[0]).toMatchObject({
      meetingId: space.meeting.id,
      confirmedPlace: { name: '서울숲' },
    });

    // 2회차가 CONFIRMED 된 뒤 expectedMembers를 명시적으로 바꿔 3회차도 생성할 수 있다.
    await prisma.meeting.update({
      where: { id: createdMeetingId },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
    });

    const thirdRes = await request(app.getHttpServer())
      .post(`/api/spaces/${space.spaceId}/meetings`)
      .set('X-Forwarded-For', '203.0.113.82')
      .set('Cookie', space.cookie)
      .send({
        meetingName: '봄나들이',
        scheduledAt: '2099-03-15T14:00:00+09:00',
        expectedMembers: 6,
      })
      .expect(201);
    expect(thirdRes.body).toMatchObject({
      meeting: {
        name: '봄나들이',
        expectedMembers: 6,
        currentMembers: 2,
        status: 'COLLECTING',
      },
    });
  });
});
