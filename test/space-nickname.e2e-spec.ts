import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { nicknameSchema } from './../src/modules/space/dto/space-validation.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

describe.skipIf(!isLocalDb)('Space Nickname API (e2e)', () => {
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
        'ratelimit:space-nickname-random:127.0.0.1',
        'ratelimit:space-nickname-random:::1',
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

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    rateLimitGuard = app.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearRateLimits();
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds } },
      });
      createdSpaceIds.length = 0;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('roomId 없이 호출하면 2~8자 유효한 랜덤 닉네임을 반환하고 바로 모임 생성에 사용할 수 있다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/nicknames/random')
      .expect(200);

    expect(Object.keys(res.body as Record<string, unknown>)).toEqual([
      'nickname',
    ]);
    const nickname = (res.body as { nickname: string }).nickname;
    expect(nicknameSchema.safeParse(nickname).success).toBe(true);
    expect(res.headers['x-ratelimit-limit']).toBe('60');
    expect(res.headers['x-ratelimit-remaining']).toBe('59');

    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '랜덤테스트',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname,
          pin: '1234',
        },
      })
      .expect(201);

    createdSpaceIds.push((createRes.body as { spaceId: string }).spaceId);
  });

  it('roomId를 전달하면 해당 공간 기존 참여자 닉네임을 제외하고, 잘못된 UUID·미존재 공간은 400·404를 반환한다', async () => {
    const hostNickname = '행복한수달';
    const memberNickname = '신나는판다';

    const createRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '중복제외방',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname: hostNickname,
          pin: '1234',
        },
      })
      .expect(201);

    const spaceId = (createRes.body as { spaceId: string }).spaceId;
    createdSpaceIds.push(spaceId);

    await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({
        nickname: memberNickname,
        pin: '5678',
      })
      .expect(201);

    for (let i = 0; i < 10; i++) {
      const nickRes = await request(app.getHttpServer())
        .get(`/api/nicknames/random?roomId=${spaceId}`)
        .expect(200);
      const generated = (nickRes.body as { nickname: string }).nickname;
      expect(generated).not.toBe(hostNickname);
      expect(generated).not.toBe(memberNickname);
      expect(nicknameSchema.safeParse(generated).success).toBe(true);
    }

    const invalidQuery = await request(app.getHttpServer())
      .get('/api/nicknames/random?roomId=not-a-uuid')
      .expect(400);
    expect(invalidQuery.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'roomId' }),
      ]),
    });

    const missingSpace = await request(app.getHttpServer())
      .get('/api/nicknames/random?roomId=00000000-0000-4000-8000-000000000000')
      .expect(404);
    expect(missingSpace.body).toMatchObject({
      code: 'SPACE_NOT_FOUND',
    });
  });

  it('Swagger 문서에 GET /api/nicknames/random 스키마가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (res.body as { paths?: Record<string, unknown> }).paths;
    const endpoint = paths?.['/api/nicknames/random'] as
      Record<string, unknown> | undefined;
    expect(endpoint?.get).toBeDefined();
  });
});
