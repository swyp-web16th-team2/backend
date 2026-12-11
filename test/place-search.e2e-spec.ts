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
  return sessionHeader ?? '';
}

describe.skipIf(!isLocalDb)('Place Search API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];
  const originalRestKey = process.env.KAKAO_REST_API_KEY;

  function restoreEnv(): void {
    if (originalRestKey === undefined) {
      delete process.env.KAKAO_REST_API_KEY;
    } else {
      process.env.KAKAO_REST_API_KEY = originalRestKey;
    }
  }

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        'ratelimit:place-search:127.0.0.1',
        'ratelimit:place-search:::1',
        'ratelimit:space-my-input-put:127.0.0.1',
        'ratelimit:space-my-input-put:::1',
      );
    }
  }

  async function createAuthenticatedSpace() {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '검색테스트',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname: '검색테스터',
          pin: '1234',
        },
      })
      .expect(201);

    const spaceId = (res.body as { spaceId: string }).spaceId;
    createdSpaceIds.push(spaceId);
    return {
      spaceId,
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

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    rateLimitGuard = app.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    restoreEnv();
    await clearRateLimits();
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds } },
      });
      createdSpaceIds.length = 0;
    }
  });

  afterAll(async () => {
    restoreEnv();
    await app?.close();
  });

  it('미인증 요청은 401 UNAUTHENTICATED, 잘못된 쿼리는 400 VALIDATION_ERROR를 반환한다', async () => {
    await request(app.getHttpServer())
      .get('/api/places/search?q=서울숲')
      .expect(401);

    const { cookie } = await createAuthenticatedSpace();

    const emptyQ = await request(app.getHttpServer())
      .get('/api/places/search?q=%20%20')
      .set('Cookie', cookie)
      .expect(400);
    expect(emptyQ.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'q' }),
      ]),
    });

    const invalidPage = await request(app.getHttpServer())
      .get('/api/places/search?q=강남역&page=0&size=20')
      .set('Cookie', cookie)
      .expect(400);
    expect(invalidPage.body).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('KAKAO_REST_API_KEY 누락 시 503은 마스킹하고, 업스트림 오류 502는 EXTERNAL_API_UNAVAILABLE로 반환한다', async () => {
    const { cookie } = await createAuthenticatedSpace();
    delete process.env.KAKAO_REST_API_KEY;

    const notConfigured = await request(app.getHttpServer())
      .get('/api/places/search?q=서울숲')
      .set('Cookie', cookie)
      .expect(503);
    expect(notConfigured.body).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: '일시적인 오류가 발생했습니다.',
    });

    process.env.KAKAO_REST_API_KEY = 'dummy-kakao-rest-key';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('upstream error', { status: 500 }),
    );

    const upstreamFail = await request(app.getHttpServer())
      .get('/api/places/search?q=서울숲')
      .set('Cookie', cookie)
      .expect(502);
    expect(upstreamFail.body).toEqual({
      code: 'EXTERNAL_API_UNAVAILABLE',
      message:
        '외부 지도 검색 서비스 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    });
  });

  it('검색어가 들어간 장소 이름을 먼저 반환하고 반환 항목을 PUT /my-input에 저장할 수 있다', async () => {
    const { spaceId, cookie } = await createAuthenticatedSpace();
    process.env.KAKAO_REST_API_KEY = 'dummy-kakao-rest-key';

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          meta: {
            total_count: 12,
            is_end: false,
          },
          documents: [
            {
              id: '100',
              place_name: '성수카페',
              address_name: '서울 성동구 성수동1가',
              road_address_name: '서울 성동구 서울숲길 10',
              x: '127.041',
              y: '37.546',
            },
            {
              id: '26808998',
              place_name: '서울숲',
              category_name: '여행 > 공원 > 도시근린공원',
              category_group_code: 'AT4',
              category_group_name: '관광명소',
              address_name: '서울 성동구 성수동1가 685-20',
              road_address_name: '서울 성동구 뚝섬로 273',
              x: '127.0374',
              y: '37.5444',
            },
            {
              id: '21160803',
              place_name: '서울숲역 수인분당선',
              category_name: '교통,수송 > 지하철,전철 > 수도권수인분당선',
              category_group_code: 'SW8',
              category_group_name: '지하철역',
              address_name: '서울 성동구 성수동1가 656-470',
              road_address_name: '서울 성동구 왕십리로 77',
              x: '127.0448',
              y: '37.5436',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const searchRes = await request(app.getHttpServer())
      .get('/api/places/search?q=서울숲&page=1&size=15')
      .set('Cookie', cookie)
      .expect(200);

    expect(searchRes.headers['x-ratelimit-limit']).toBe('60');
    expect(searchRes.headers['x-ratelimit-remaining']).toBe('59');
    expect(searchRes.body).toEqual({
      items: [
        {
          externalPlaceId: '26808998',
          name: '서울숲',
          address: '서울 성동구 뚝섬로 273',
          district: '성동구',
          category: '관광명소',
          subwayLine: null,
          latitude: 37.5444,
          longitude: 127.0374,
        },
        {
          externalPlaceId: '21160803',
          name: '서울숲역 수인분당선',
          address: '서울 성동구 왕십리로 77',
          district: '성동구',
          category: '지하철역',
          subwayLine: '서울숲역',
          latitude: 37.5436,
          longitude: 127.0448,
        },
        {
          externalPlaceId: '100',
          name: '성수카페',
          address: '서울 성동구 서울숲길 10',
          district: '성동구',
          category: null,
          subwayLine: null,
          latitude: 37.546,
          longitude: 127.041,
        },
      ],
      meta: {
        page: 1,
        size: 15,
        totalCount: 12,
        isEnd: false,
      },
    });

    const body = searchRes.body as {
      items: Array<{
        externalPlaceId: string;
        name: string;
        address: string;
        category: string | null;
        subwayLine: string | null;
        latitude: number;
        longitude: number;
      }>;
    };

    const startingPoint = body.items[1];
    const proposedPlace = body.items[0];

    const putRes = await request(app.getHttpServer())
      .put(`/api/spaces/${spaceId}/my-input`)
      .set('Cookie', cookie)
      .send({
        startingPoint: {
          name: startingPoint.name,
          address: startingPoint.address,
          latitude: startingPoint.latitude,
          longitude: startingPoint.longitude,
        },
        tastes: ['산책', '힐링', '여유'],
        proposedPlace: {
          name: proposedPlace.name,
          address: proposedPlace.address,
          category: proposedPlace.category,
          subwayLine: proposedPlace.subwayLine,
          latitude: proposedPlace.latitude,
          longitude: proposedPlace.longitude,
          externalPlaceId: proposedPlace.externalPlaceId,
        },
      })
      .expect(200);

    expect(putRes.body).toMatchObject({
      completed: true,
      startingPoint: {
        name: '서울숲역 수인분당선',
        address: '서울 성동구 왕십리로 77',
      },
      proposedPlace: {
        externalPlaceId: '26808998',
        name: '서울숲',
        address: '서울 성동구 뚝섬로 273',
      },
    });
  });
});
