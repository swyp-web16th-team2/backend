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

describe.skipIf(!isLocalDb)('Space MyInput API (e2e)', () => {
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
        'ratelimit:space-my-input-get:127.0.0.1',
        'ratelimit:space-my-input-get:::1',
        'ratelimit:space-my-input-put:127.0.0.1',
        'ratelimit:space-my-input-put:::1',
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

  async function joinSpace(roomId: string, nickname: string) {
    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${roomId}/profiles`)
      .send({ nickname, pin: '5678' })
      .expect(201);

    return {
      profileId: (res.body as { profile: { id: string } }).profile.id,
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

  it('인증이 없거나 다른 스페이스 세션이거나 잘못된 입력이면 401·403·400을 반환한다', async () => {
    const spaceA = await createSpaceAsHost('방장A');
    const spaceB = await createSpaceAsHost('방장B');

    const unauthGet = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/my-input`)
      .expect(401);
    expect(unauthGet.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    await request(app.getHttpServer())
      .put(`/api/spaces/${spaceA.spaceId}/my-input`)
      .send({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페', '야경'],
      })
      .expect(401);

    const crossSpaceGet = await request(app.getHttpServer())
      .get(`/api/spaces/${spaceA.spaceId}/my-input`)
      .set('Cookie', spaceB.cookie)
      .expect(403);
    expect(crossSpaceGet.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });

    const crossSpacePut = await request(app.getHttpServer())
      .put(`/api/spaces/${spaceA.spaceId}/my-input`)
      .set('Cookie', spaceB.cookie)
      .send({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페', '야경'],
      })
      .expect(403);
    expect(crossSpacePut.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });

    const invalidTaste = await request(app.getHttpServer())
      .put(`/api/spaces/${spaceA.spaceId}/my-input`)
      .set('Cookie', spaceA.cookie)
      .send({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '맛집', '카페'],
      })
      .expect(400);
    expect(invalidTaste.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('초기 조회·저장·GET /api/me 연동·동일 externalPlaceId 중복 방지·고아 후보 정리를 검증한다', async () => {
    const host = await createSpaceAsHost('유저1');
    const member2 = await joinSpace(host.spaceId, '유저2');
    const member3 = await joinSpace(host.spaceId, '유저3');

    // 초기 빈 조회
    const initialGet = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .expect(200);

    expect(initialGet.body).toEqual({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      meetingStatus: 'COLLECTING',
      completed: false,
      startingPoint: null,
      tastes: [],
      tasteCompletedAt: null,
      proposedPlace: null,
      placeProposalSkipped: false,
      placeProposalCompletedAt: null,
      progress: {
        expectedMembers: 4,
        completedMembers: 0,
      },
    });

    // 1) host가 externalPlaceId='kakao-shared-1' 장소 제안 저장
    const hostSave = await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: ' 강남역 ',
          address: ' 서울 강남구 강남대로 396 ',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페', '야경'],
        proposedPlace: {
          name: ' 서울숲공원 ',
          address: ' 서울 성동구 뚝섬로 273 ',
          category: ' 공원 ',
          subwayLine: ' 서울숲역 ',
          latitude: 37.5444,
          longitude: 127.0374,
          externalPlaceId: ' kakao-shared-1 ',
        },
      })
      .expect(200);

    expect(hostSave.body).toEqual({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      meetingStatus: 'COLLECTING',
      completed: true,
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
        completedAt: expect.any(String),
      },
      tastes: ['맛집', '카페', '야경'],
      tasteCompletedAt: expect.any(String),
      proposedPlace: {
        candidateId: expect.any(String),
        name: '서울숲공원',
        category: '공원',
        address: '서울 성동구 뚝섬로 273',
        subwayLine: '서울숲역',
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: 'kakao-shared-1',
      },
      placeProposalSkipped: false,
      placeProposalCompletedAt: expect.any(String),
      progress: {
        expectedMembers: 4,
        completedMembers: 1,
      },
    });

    // GET /api/me 에서도 myInput 3종이 true로 반영된다.
    const meRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', host.cookie)
      .expect(200);
    expect(
      (meRes.body as { meeting: { myInput: unknown } }).meeting.myInput,
    ).toEqual({
      startingPointCompleted: true,
      tasteCompleted: true,
      placeProposalCompleted: true,
    });

    // 2) member2 & member3가 동시(Promise.all)로 동일 externalPlaceId='kakao-shared-1'을 제안해도 후보 1개만 생성된다.
    const [m2Save, m3Save] = await Promise.all([
      request(app.getHttpServer())
        .put(`/api/spaces/${host.spaceId}/my-input`)
        .set('Cookie', member2.cookie)
        .send({
          startingPoint: {
            name: '홍대입구역',
            address: '서울 마포구 양화로 160',
            latitude: 37.5575,
            longitude: 126.9245,
          },
          tastes: ['감성', '핫플', '포토존'],
          proposedPlace: {
            name: '서울숲공원',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
            externalPlaceId: 'kakao-shared-1',
          },
        }),
      request(app.getHttpServer())
        .put(`/api/spaces/${host.spaceId}/my-input`)
        .set('Cookie', member3.cookie)
        .send({
          startingPoint: {
            name: '잠실역',
            address: '서울 송파구 올림픽로 265',
            latitude: 37.5133,
            longitude: 127.1001,
          },
          tastes: ['힐링', '여유', '산책'],
          proposedPlace: {
            name: '서울숲공원',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
            externalPlaceId: 'kakao-shared-1',
          },
        }),
    ]);

    expect(m2Save.status).toBe(200);
    expect(m3Save.status).toBe(200);
    const sharedCandidateId = (
      hostSave.body as { proposedPlace: { candidateId: string } }
    ).proposedPlace.candidateId;
    expect(
      (m2Save.body as { proposedPlace: { candidateId: string } }).proposedPlace
        .candidateId,
    ).toBe(sharedCandidateId);
    expect(
      (m3Save.body as { proposedPlace: { candidateId: string } }).proposedPlace
        .candidateId,
    ).toBe(sharedCandidateId);
    expect(
      await prisma.placeCandidate.count({
        where: { meetingId: host.meetingId },
      }),
    ).toBe(1);

    // 3) host가 커스텀 장소(externalPlaceId: null)로 수정해도 공용 kakao-shared-1 후보는 유지된다.
    const hostCustom = await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: '선릉역',
          address: '서울 강남구 테헤란로 340',
          latitude: 37.5045,
          longitude: 127.049,
        },
        tastes: ['맛집', '카페', '가성비'],
        proposedPlace: {
          name: '선릉정',
          address: '서울 강남구 테헤란로',
          latitude: 37.505,
          longitude: 127.05,
        },
      })
      .expect(200);

    const customCandidateId = (
      hostCustom.body as { proposedPlace: { candidateId: string } }
    ).proposedPlace.candidateId;
    expect(customCandidateId).not.toBe(sharedCandidateId);
    expect(
      await prisma.placeCandidate.count({
        where: { meetingId: host.meetingId },
      }),
    ).toBe(2);

    // 4) host가 proposedPlace: null(건너뛰기)로 다시 수정하면 아무도 참조하지 않는 커스텀 후보가 정리된다.
    const hostSkip = await request(app.getHttpServer())
      .put(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .send({
        startingPoint: {
          name: '선릉역',
          address: '서울 강남구 테헤란로 340',
          latitude: 37.5045,
          longitude: 127.049,
        },
        tastes: ['맛집', '카페', '가성비'],
        proposedPlace: null,
      })
      .expect(200);

    expect(hostSkip.body).toMatchObject({
      completed: true,
      proposedPlace: null,
      placeProposalSkipped: true,
      progress: {
        expectedMembers: 4,
        completedMembers: 3,
      },
    });
    expect(
      await prisma.placeCandidate.count({
        where: { meetingId: host.meetingId },
      }),
    ).toBe(1);
    expect(
      await prisma.placeCandidate.findUnique({
        where: { id: customCandidateId },
      }),
    ).toBeNull();

    // GET 재조회도 동일 결과를 반환한다.
    const finalGet = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/my-input`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(finalGet.body).toMatchObject({
      completed: true,
      startingPoint: {
        name: '선릉역',
        address: '서울 강남구 테헤란로 340',
      },
      tastes: ['맛집', '카페', '가성비'],
      proposedPlace: null,
      placeProposalSkipped: true,
      progress: {
        expectedMembers: 4,
        completedMembers: 3,
      },
    });
  });

  it('투표가 시작되었거나 종료된 상태에서는 PUT이 409 MEETING_INPUT_CLOSED로 차단되고 GET은 허용된다', async () => {
    const host = await createSpaceAsHost('모임장');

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

    for (const status of ['VOTING', 'CONFIRMED'] as const) {
      await prisma.meeting.update({
        where: { id: host.meetingId },
        data: { status },
      });

      const closedPut = await request(app.getHttpServer())
        .put(`/api/spaces/${host.spaceId}/my-input`)
        .set('Cookie', host.cookie)
        .send({
          startingPoint: {
            name: '역삼역',
            address: '서울 강남구',
            latitude: 37.5,
            longitude: 127.036,
          },
          tastes: ['힐링', '여유', '산책'],
        })
        .expect(409);

      expect(closedPut.body).toMatchObject({
        code: 'MEETING_INPUT_CLOSED',
      });

      await request(app.getHttpServer())
        .get(`/api/spaces/${host.spaceId}/my-input`)
        .set('Cookie', host.cookie)
        .expect(200);
    }
  });

  it('Swagger 문서에 GET/PUT /api/spaces/{roomId}/my-input 스키마가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (res.body as { paths?: Record<string, unknown> }).paths;
    const endpoint = paths?.['/api/spaces/{roomId}/my-input'] as
      Record<string, unknown> | undefined;
    expect(endpoint?.get).toBeDefined();
    expect(endpoint?.put).toBeDefined();
  });
});
