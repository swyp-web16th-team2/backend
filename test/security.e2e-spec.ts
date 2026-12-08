import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard.js';
import { PrismaService } from '../src/db/prisma.service.js';
import { RedisService } from '../src/redis/redis.service.js';
import { setupApp } from '../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);
const hasLocalDbAndRedis = isLocalDb && Boolean(process.env.REDIS_URL);

const TEST_IP = '203.0.113.199';

describe.skipIf(!hasLocalDbAndRedis)(
  '보안 헤더 · CSRF · NFC 정규화 E2E',
  () => {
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
      setupApp(app, {
        corsOriginsEnv:
          'http://localhost:5173,https://swyp-web16th-team2.github.io',
        swagger: { user: '', password: '', nodeEnv: 'test' },
      });
      await app.init();

      prisma = moduleRef.get(PrismaService);
      redis = moduleRef.get(RedisService);
      rateLimitGuard = moduleRef.get(RateLimitGuard);
    });

    afterEach(async () => {
      rateLimitGuard.clearMemoryBuckets();
      if (redis.configured) {
        const keys = await redis.keys(`ratelimit:*:${TEST_IP}`);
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

    it('기본 보안 헤더를 설정하고 x-powered-by를 숨기며 CSRF 폼/불허 Origin을 차단한다', async () => {
      const getRes = await request(app.getHttpServer())
        .get('/api/nicknames/random')
        .set('X-Forwarded-For', TEST_IP)
        .expect(200);
      expect(getRes.headers['x-powered-by']).toBeUndefined();
      expect(getRes.headers['x-content-type-options']).toBe('nosniff');
      expect(getRes.headers['x-frame-options']).toBe('DENY');
      expect(getRes.headers['referrer-policy']).toBe('no-referrer');

      const formShare = await request(app.getHttpServer())
        .post('/api/spaces/550e8400-e29b-41d4-a716-446655440000/share')
        .set('X-Forwarded-For', TEST_IP)
        .type('form')
        .send({ dummy: '1' })
        .expect(415);
      expect(formShare.body).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });

      const crossOriginRes = await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'https://attacker.example')
        .send({
          spaceName: '성수번개',
          scheduledAt: '2026-12-20T18:00:00+09:00',
          expectedMembers: 4,
          host: { nickname: '윤하', pin: '0123' },
        })
        .expect(403);
      expect(crossOriginRes.body).toMatchObject({
        code: 'CSRF_ORIGIN_DENIED',
      });

      const nullOriginRes = await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'null')
        .send({
          spaceName: '성수번개',
          scheduledAt: '2026-12-20T18:00:00+09:00',
          expectedMembers: 4,
          host: { nickname: '윤하', pin: '0123' },
        })
        .expect(403);
      expect(nullOriginRes.body).toMatchObject({
        code: 'CSRF_ORIGIN_DENIED',
      });
    });

    it('허용된 CORS Origin 요청은 통과하고, NFD/NFC 닉네임 중복은 정규화되어 409 NICKNAME_TAKEN으로 차단된다', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'https://swyp-web16th-team2.github.io')
        .send({
          spaceName: '성수번개',
          scheduledAt: '2026-12-20T18:00:00+09:00',
          expectedMembers: 4,
          host: {
            nickname: '윤하',
            pin: '0123',
            photoUrl: null,
          },
        })
        .expect(201);

      const spaceId = (created.body as { spaceId: string }).spaceId;
      createdSpaceIds.push(spaceId);

      // 동일 닉네임의 NFD 형태 입력 시 NFC로 정규화되어 중복으로 차단된다.
      const nfdNickname = '\u110B\u1172\u11AB\u1112\u1161';
      const dupRes = await request(app.getHttpServer())
        .post(`/api/spaces/${spaceId}/profiles`)
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'https://swyp-web16th-team2.github.io')
        .send({
          nickname: nfdNickname,
          pin: '5678',
          photoUrl: null,
        })
        .expect(409);

      expect(dupRes.body).toMatchObject({ code: 'NICKNAME_TAKEN' });
    });

    it('허용된 localhost Origin 요청에는 SameSite=None; Secure, 일반 도메인 Origin에는 SameSite=Lax 쿠키를 발급·갱신·삭제한다', async () => {
      const prodRes = await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'https://swyp-web16th-team2.github.io')
        .send({
          spaceName: '성수번개',
          scheduledAt: '2026-12-20T18:00:00+09:00',
          expectedMembers: 4,
          host: { nickname: '윤하', pin: '0123' },
        })
        .expect(201);
      createdSpaceIds.push((prodRes.body as { spaceId: string }).spaceId);
      const prodCookieHeader = prodRes.headers['set-cookie']?.[0] ?? '';
      expect(prodCookieHeader).toContain('SameSite=Lax');

      const localRes = await request(app.getHttpServer())
        .post('/api/spaces')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'http://localhost:5173')
        .send({
          spaceName: '강남번개',
          scheduledAt: '2026-12-20T18:00:00+09:00',
          expectedMembers: 4,
          host: { nickname: '태일', pin: '0123' },
        })
        .expect(201);
      createdSpaceIds.push((localRes.body as { spaceId: string }).spaceId);
      const localSetCookie = localRes.headers['set-cookie']?.[0] ?? '';
      expect(localSetCookie).toContain('SameSite=None');
      expect(localSetCookie).toContain('Secure');

      const sessionCookiePair = localSetCookie.split(';')[0] ?? '';
      const meRes = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', sessionCookiePair)
        .expect(200);
      expect(meRes.headers['set-cookie']?.[0] ?? '').toContain('SameSite=None');

      const logoutRes = await request(app.getHttpServer())
        .delete('/api/session')
        .set('X-Forwarded-For', TEST_IP)
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', sessionCookiePair)
        .expect(204);
      expect(logoutRes.headers['set-cookie']?.[0] ?? '').toContain(
        'SameSite=None',
      );
    });
  },
);
