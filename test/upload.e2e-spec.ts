import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { photoUrlSchema } from './../src/modules/space/dto/space-validation.js';
import { MAX_PROFILE_PHOTO_BYTES } from './../src/modules/upload/image-magic-bytes.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('Upload API (e2e)', () => {
  let app: INestApplication<App>;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;

  const originalEnv = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: process.env.SUPABASE_STORAGE_BUCKET,
  };

  function restoreEnv(): void {
    if (originalEnv.url === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = originalEnv.url;
    }
    if (originalEnv.key === undefined) {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    } else {
      process.env.SUPABASE_SERVICE_ROLE_KEY = originalEnv.key;
    }
    if (originalEnv.bucket === undefined) {
      delete process.env.SUPABASE_STORAGE_BUCKET;
    } else {
      process.env.SUPABASE_STORAGE_BUCKET = originalEnv.bucket;
    }
  }

  async function clearUploadRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:profile-photo-upload:127.0.0.1',
        'ratelimit:profile-photo-upload:::1',
        'ratelimit:profile-photo-upload:203.0.113.70',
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
    redis = moduleRef.get(RedisService);
    rateLimitGuard = moduleRef.get(RateLimitGuard);
    await clearUploadRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    restoreEnv();
    await clearUploadRateLimits();
  });

  afterAll(async () => {
    restoreEnv();
    await app.close();
  });

  it('파일이 없거나 SVG 등 위장 파일이면 400 VALIDATION_ERROR를, 5MB 초과 시 413 PAYLOAD_TOO_LARGE를 반환한다', async () => {
    const missing = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .expect(400);
    expect(missing.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const fakePng = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .attach('file', Buffer.from('<svg onload=alert(1)>', 'utf8'), {
        filename: 'evil.png',
        contentType: 'image/png',
      })
      .expect(400);
    expect(fakePng.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const oversized = Buffer.alloc(MAX_PROFILE_PHOTO_BYTES + 1);
    PNG_HEADER.copy(oversized);
    const tooLarge = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .attach('file', oversized, {
        filename: 'big.png',
        contentType: 'image/png',
      })
      .expect(413);
    expect(tooLarge.body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('Supabase 설정이 없으면 503을, 업스트림 오류 시 502를 반환한다', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const notConfigured = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .attach('file', PNG_HEADER, {
        filename: 'avatar.png',
        contentType: 'image/png',
      })
      .expect(503);
    expect(notConfigured.body).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: '일시적인 오류가 발생했습니다.',
    });

    process.env.SUPABASE_URL = 'https://yiuhwvartiqlgtsuidag.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-role-key';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('upstream error', { status: 500 }),
    );

    const upstreamFail = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .attach('file', JPEG_HEADER, {
        filename: 'avatar.jpg',
        contentType: 'image/jpeg',
      })
      .expect(502);
    expect(upstreamFail.body).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: '일시적인 오류가 발생했습니다.',
    });
    expect(JSON.stringify(upstreamFail.body)).not.toContain(
      'test-secret-role-key',
    );
  });

  it('유효한 이미지 업로드 시 201과 photoUrl을 반환하고 IP 레이트 리밋(분당 10회)을 적용한다', async () => {
    process.env.SUPABASE_URL = 'https://yiuhwvartiqlgtsuidag.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-role-key';
    process.env.SUPABASE_STORAGE_BUCKET = 'profile-photos';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ Key: 'ok' }), { status: 200 }),
      );

    const uploadRes = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .set('X-Forwarded-For', '203.0.113.70')
      .attach('file', PNG_HEADER, {
        filename: '../../weird name.webp',
        contentType: 'image/webp',
      })
      .expect(201);

    const { photoUrl } = uploadRes.body as { photoUrl: string };
    expect(photoUrl).toMatch(
      /^https:\/\/yiuhwvartiqlgtsuidag\.supabase\.co\/storage\/v1\/object\/public\/profile-photos\/profiles\/[0-9a-f-]+\.png$/,
    );
    expect(photoUrlSchema.parse(photoUrl)).toBe(photoUrl);

    for (let i = 0; i < 9; i++) {
      await request(app.getHttpServer())
        .post('/api/uploads/profile-photo')
        .set('X-Forwarded-For', '203.0.113.70')
        .attach('file', PNG_HEADER, {
          filename: 'avatar.png',
          contentType: 'image/png',
        })
        .expect(201);
    }

    const rateLimited = await request(app.getHttpServer())
      .post('/api/uploads/profile-photo')
      .set('X-Forwarded-For', '203.0.113.70')
      .attach('file', PNG_HEADER, {
        filename: 'avatar.png',
        contentType: 'image/png',
      })
      .expect(429);
    expect(rateLimited.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(fetchSpy).toHaveBeenCalledTimes(10);
  });

  it('Swagger 문서에 multipart/form-data 기반 POST /api/uploads/profile-photo가 등록된다', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const paths = (res.body as { paths?: Record<string, unknown> }).paths;
    const post = (
      paths?.['/api/uploads/profile-photo'] as
        | { post?: { requestBody?: { content?: Record<string, unknown> } } }
        | undefined
    )?.post;
    expect(post?.requestBody?.content?.['multipart/form-data']).toBeDefined();
  });
});
