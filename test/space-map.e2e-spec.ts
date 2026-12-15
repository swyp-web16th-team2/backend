import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { CitydataClient } from './../src/modules/map/congestion/citydata.client.js';
import { citydataBody } from './../src/modules/map/congestion/citydata.fixture.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const TEST_ACC_PREFIX = 'e2e-map-';
// 서울숲
const SEOUL_FOREST = { latitude: 37.5444, longitude: 127.0374 };

function extractSessionHeader(setCookieHeader: unknown): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter((v): v is string => typeof v === 'string')
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];
  const sessionHeader = headers.find((h) => h.startsWith('moit_session='));
  expect(sessionHeader).toBeDefined();
  return sessionHeader ?? '';
}

describe.skipIf(!isLocalDb)('Space Map API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        ...['space-create', 'space-join', 'space-map-get'].flatMap((prefix) => [
          `ratelimit:${prefix}:127.0.0.1`,
          `ratelimit:${prefix}:::1`,
        ]),
      );
    }
  }

  async function createSpace() {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '돼지꿀꿀모여라',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname: '모임장', pin: '1234' },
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

  /** 투표·확정 API를 거치지 않고 DB를 직접 바꿔 확정 상태를 만든다. */
  async function confirm(meetingId: string, place = SEOUL_FOREST) {
    await prisma.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        confirmedPlaceName: '서울숲',
        confirmedPlaceAddress: '서울 성동구 뚝섬로 273',
        confirmedPlaceLat: place.latitude,
        confirmedPlaceLng: place.longitude,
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
    await prisma.roadIncident.deleteMany({
      where: { accId: { startsWith: TEST_ACC_PREFIX } },
    });
    // 혼잡도는 10분 캐시라, 테스트가 저장한 기록을 지워야 다음 실행에서도 서울시 호출(모킹)을 확인할 수 있다.
    await prisma.areaCongestion.deleteMany({
      where: {
        areaCode: 'POI101',
        measuredAt: new Date('2026-12-09T01:50:00.000Z'),
      },
    });
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds.splice(0) } },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('미인증·타 스페이스면 401·403, 확정 전이면 available=false', async () => {
    const spaceA = await createSpace();
    const spaceB = await createSpace();

    await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/map`)
      .expect(401);
    const forbidden = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/map`)
      .set('Cookie', spaceB.cookie)
      .expect(403);
    expect(forbidden.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });

    const res = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/map`)
      .set('Cookie', spaceA.cookie)
      .expect(200);
    expect(res.body).toEqual({
      spaceId: spaceA.spaceId,
      meetingId: spaceA.meetingId,
      status: 'COLLECTING',
      isHost: true,
      available: false,
      supported: false,
      center: null,
      congestion: null,
      roadControl: null,
    });
  });

  it('확정 후에는 혼잡도와 반경 1km 안 진행 중인 통제만 반환한다', async () => {
    const space = await createSpace();
    await confirm(space.meetingId);
    const fetchArea = vi
      .spyOn(CitydataClient.prototype, 'fetchArea')
      .mockResolvedValue(
        citydataBody({ AREA_CD: 'POI101', AREA_CONGEST_LVL: '약간 붐빔' }),
      );

    const now = Date.now();
    const base = {
      accType: 'A04',
      accDtype: '04B01',
      type: 'CONSTRUCTION' as const,
      startedAt: new Date(now - 60 * 60 * 1000),
      lastSeenAt: new Date(now - 60 * 1000),
    };
    await prisma.roadIncident.createMany({
      data: [
        {
          ...base,
          accId: `${TEST_ACC_PREFIX}near`,
          linkId: '9990000001',
          roadName: '뚝섬로',
          startNodeName: '성수사거리',
          endNodeName: '서울숲입구',
          description:
            '뚝섬로 도로보수공사\n-장소 : 뚝섬로 성수사거리\n-통제 : 1개 차로 부분통제',
          latitude: 37.5454,
          longitude: 127.0374,
          expectedClearAt: null,
        },
        {
          ...base,
          accId: `${TEST_ACC_PREFIX}cleared`,
          description: '이미 해제된 공사',
          latitude: 37.545,
          longitude: 127.0374,
          expectedClearAt: new Date(now - 60 * 1000),
        },
        {
          ...base,
          accId: `${TEST_ACC_PREFIX}far`,
          description: '멀리 있는 공사',
          latitude: 37.5444,
          longitude: 127.0574,
          expectedClearAt: null,
        },
      ],
    });

    const res = await request(app.getHttpServer())
      .get(`/api/spaces/${space.spaceId}/map`)
      .set('Cookie', space.cookie)
      .expect(200);

    expect(fetchArea).toHaveBeenCalledWith('POI101');
    expect(res.body).toMatchObject({
      status: 'CONFIRMED',
      available: true,
      supported: true,
      center: { name: '서울숲', latitude: 37.5444, longitude: 127.0374 },
      congestion: {
        areaCode: 'POI101',
        areaName: '서울숲공원',
        level: 'SLIGHTLY_CROWDED',
      },
      roadControl: { radiusM: 1000, hasControl: true },
    });
    const ids = (res.body.roadControl.items as Array<{ id: string }>).map(
      (item) => item.id,
    );
    expect(ids).toContain(`${TEST_ACC_PREFIX}near`);
    expect(ids).not.toContain(`${TEST_ACC_PREFIX}cleared`);
    expect(ids).not.toContain(`${TEST_ACC_PREFIX}far`);
    const near = (
      res.body.roadControl.items as Array<Record<string, unknown>>
    ).find((item) => item.id === `${TEST_ACC_PREFIX}near`);
    expect(near).toMatchObject({
      roadName: '뚝섬로',
      startNodeName: '성수사거리',
      endNodeName: '서울숲입구',
      title: '뚝섬로 도로보수공사',
      place: '뚝섬로 성수사거리',
      control: '1개 차로 부분통제',
    });
  });

  it('서울 밖 확정 장소면 supported=false', async () => {
    const space = await createSpace();
    await confirm(space.meetingId, { latitude: 37.3925, longitude: 126.6392 });
    const fetchArea = vi.spyOn(CitydataClient.prototype, 'fetchArea');

    const res = await request(app.getHttpServer())
      .get(`/api/spaces/${space.spaceId}/map`)
      .set('Cookie', space.cookie)
      .expect(200);

    expect(res.body).toMatchObject({
      available: true,
      supported: false,
      congestion: null,
      roadControl: null,
    });
    expect(fetchArea).not.toHaveBeenCalled();
  });
});
