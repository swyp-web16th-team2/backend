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

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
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
  return sessionHeader ?? '';
}

describe.skipIf(!isLocalDb)('Space Home API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      const prefixes = [
        'space-create',
        'space-join',
        'space-home-get',
        'meeting-end',
      ];
      await redis.del(
        ...prefixes.flatMap((prefix) => [
          `ratelimit:${prefix}:127.0.0.1`,
          `ratelimit:${prefix}:::1`,
        ]),
      );
    }
  }

  async function createSpaceAsHost(nickname = '모임장') {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '강남번개',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname, pin: '1234' },
      })
      .expect(201);

    const body = res.body as { spaceId: string; meeting: { id: string } };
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

  /** 투표·확정 API가 아직 없어서 DB를 직접 바꿔 확정 상태를 만든다. */
  async function confirmMeeting(meetingId: string, scheduledAt: Date) {
    await prisma.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'CONFIRMED',
        scheduledAt,
        confirmedAt: new Date(),
        confirmedPlaceName: '서울숲',
        confirmedPlaceAddress: '서울 성동구 뚝섬로 273',
        confirmedPlaceLat: 37.5444,
        confirmedPlaceLng: 127.0374,
      },
    });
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

    await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/home`)
      .expect(401);

    const invalidRoom = await request(app.getHttpServer())
      .get('/api/spaces/not-a-uuid/home')
      .set('Cookie', spaceA.cookie)
      .expect(400);
    expect(invalidRoom.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const invalidMeeting = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings/not-a-uuid/end`)
      .set('Cookie', spaceA.cookie)
      .expect(400);
    expect(invalidMeeting.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const crossSpace = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/home`)
      .set('Cookie', spaceB.cookie)
      .expect(403);
    expect(crossSpace.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });
  });

  it('확정 전 홈은 장소 없이 상태만 반환하고 종료 요청은 409 MEETING_NOT_CONFIRMED', async () => {
    const host = await createSpaceAsHost();
    await joinSpace(host.spaceId, '모임원');

    const home = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/home`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(home.body).toMatchObject({
      spaceId: host.spaceId,
      spaceName: '강남번개',
      memberCount: 2,
      meetingId: host.meetingId,
      status: 'COLLECTING',
      isHost: true,
      confirmedPlace: null,
      canEnd: false,
      endedAt: null,
    });
    expect(home.body.dDay).toBeGreaterThan(0);

    const end = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings/${host.meetingId}/end`)
      .set('Cookie', host.cookie)
      .expect(409);
    expect(end.body).toMatchObject({ code: 'MEETING_NOT_CONFIRMED' });
  });

  it('확정 후 모임 당일이면 canEnd false, 종료 요청은 409 MEETING_NOT_FINISHED', async () => {
    const host = await createSpaceAsHost();
    await confirmMeeting(host.meetingId, new Date());

    const home = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/home`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(home.body).toMatchObject({
      status: 'CONFIRMED',
      confirmedPlace: {
        name: '서울숲',
        address: '서울 성동구 뚝섬로 273',
        latitude: 37.5444,
        longitude: 127.0374,
      },
      canEnd: false,
    });

    const end = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings/${host.meetingId}/end`)
      .set('Cookie', host.cookie)
      .expect(409);
    expect(end.body).toMatchObject({ code: 'MEETING_NOT_FINISHED' });
  });

  it('모임 다음 날부터 모임원은 403 HOST_ONLY_ACTION, 모임장은 종료할 수 있고 재요청은 같은 결과를 반환한다', async () => {
    const host = await createSpaceAsHost();
    const memberCookie = await joinSpace(host.spaceId, '모임원');
    await confirmMeeting(host.meetingId, new Date(Date.now() - TWO_DAYS_MS));

    const memberHome = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/home`)
      .set('Cookie', memberCookie)
      .expect(200);
    expect(memberHome.body).toMatchObject({ isHost: false, canEnd: false });

    const hostHome = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/home`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(hostHome.body).toMatchObject({ isHost: true, canEnd: true });

    const memberEnd = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings/${host.meetingId}/end`)
      .set('Cookie', memberCookie)
      .expect(403);
    expect(memberEnd.body).toMatchObject({ code: 'HOST_ONLY_ACTION' });

    const first = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings/${host.meetingId}/end`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(first.body).toMatchObject({
      meetingId: host.meetingId,
      status: 'ENDED',
    });
    expect(typeof first.body.endedAt).toBe('string');

    const second = await request(app.getHttpServer())
      .post(`/api/spaces/${host.spaceId}/meetings/${host.meetingId}/end`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(second.body).toEqual(first.body);

    const endedHome = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/home`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(endedHome.body).toMatchObject({
      status: 'ENDED',
      canEnd: false,
      endedAt: first.body.endedAt,
    });
  });

  it('다른 스페이스의 meetingId로 종료하면 404 MEETING_NOT_FOUND', async () => {
    const spaceA = await createSpaceAsHost('방장A');
    const spaceB = await createSpaceAsHost('방장B');
    await confirmMeeting(spaceB.meetingId, new Date(Date.now() - TWO_DAYS_MS));

    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceA.spaceId}/meetings/${spaceB.meetingId}/end`)
      .set('Cookie', spaceA.cookie)
      .expect(404);
    expect(res.body).toMatchObject({ code: 'MEETING_NOT_FOUND' });

    const meetingB = await prisma.meeting.findUniqueOrThrow({
      where: { id: spaceB.meetingId },
    });
    expect(meetingB.status).toBe('CONFIRMED');
  });
});
