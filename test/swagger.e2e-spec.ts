import {
  Body,
  Controller,
  type INestApplication,
  Logger,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { z } from 'zod';
import { AppModule } from './../src/app.module.js';
import { ZodValidationPipe } from './../src/common/pipes/zod-validation.pipe.js';
import { setupApp, type SetupAppOptions } from './../src/setup-app.js';

const sampleBodySchema = z.object({
  nickname: z.string().min(2).max(8),
});

type SampleBody = z.infer<typeof sampleBodySchema>;

@ApiTags('Sample')
@Controller('swagger-test')
class SwaggerTestController {
  @Post('zod')
  @ApiOperation({ summary: 'Zod 스키마 테스트' })
  echo(
    @Body({
      schema: sampleBodySchema,
      pipes: [new ZodValidationPipe(sampleBodySchema)],
    })
    body: SampleBody,
  ) {
    return body;
  }
}

function encodeBasicAuth(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;
}

async function createTestApp(
  options?: SetupAppOptions,
): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [SwaggerTestController],
  }).compile();

  const app = moduleRef.createNestApplication();
  setupApp(app, options);
  await app.init();
  return app;
}

describe('Swagger 설정 (e2e)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('비운영 환경에서 계정이 없으면 인증 없이 열린다', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createTestApp({
        swagger: { user: '', password: '', nodeEnv: 'test' },
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('GET /api/docs 와 /api/docs/ 에서 Swagger UI HTML을 반환한다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('SWYP API Docs');
      expect(res.text).toContain('id="swagger-ui"');

      await request(app.getHttpServer()).get('/api/docs/').expect(200);
    });

    it('GET /api/docs-json 에서 OpenAPI 스펙(세션 쿠키·경로·Zod 스키마 포함)을 반환한다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);

      expect(res.body.info).toMatchObject({
        title: 'SWYP API',
        version: '0.0.1',
      });
      expect(res.body.components?.securitySchemes?.swyp_session).toEqual({
        type: 'apiKey',
        in: 'cookie',
        name: 'swyp_session',
        description: '스페이스 참여자 세션 쿠키',
      });
      expect(res.body.paths?.['/']?.get).toBeDefined();
      expect(res.body.paths?.['/health']?.get).toBeDefined();
      expect(
        res.body.paths?.['/api/swagger-test/zod']?.post?.requestBody?.content?.[
          'application/json'
        ]?.schema,
      ).toMatchObject({
        type: 'object',
        properties: {
          nickname: {
            type: 'string',
            minLength: 2,
            maxLength: 8,
          },
        },
        required: ['nickname'],
      });
    });

    it('GET /api/docs-yaml 에서 YAML 문서를 반환한다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-yaml')
        .expect(200);
      expect(res.headers['content-type']).toContain('text/yaml');
      expect(res.text).toContain('title: SWYP API');
    });
  });

  describe('운영 환경 포함 Basic Auth가 설정되면 인증을 요구한다', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createTestApp({
        swagger: {
          user: 'swyp-admin',
          password: 'super-secret:password',
          nodeEnv: 'production',
        },
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('인증 헤더가 없으면 Swagger UI·init JS·JSON·YAML 모두 401을 반환한다', async () => {
      for (const path of [
        '/api/docs',
        '/api/docs/',
        '/api/docs/swagger-ui-init.js',
        '/api/docs-json',
        '/api/docs-yaml',
      ]) {
        const res = await request(app.getHttpServer()).get(path).expect(401);
        expect(res.headers['www-authenticate']).toBe(
          'Basic realm="SWYP Swagger Docs"',
        );
        expect(res.body).toEqual({
          code: 'UNAUTHORIZED',
          message: '인증이 필요합니다.',
        });
      }
    });

    it('잘못된 Basic Auth 헤더면 401을 반환한다', async () => {
      await request(app.getHttpServer())
        .get('/api/docs-json')
        .set('Authorization', encodeBasicAuth('swyp-admin', 'wrong'))
        .expect(401);
    });

    it('올바른 Basic Auth 헤더면 Swagger UI·init JS·JSON을 반환한다', async () => {
      const auth = encodeBasicAuth('swyp-admin', 'super-secret:password');

      await request(app.getHttpServer())
        .get('/api/docs')
        .set('Authorization', auth)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/docs/swagger-ui-init.js')
        .set('Authorization', auth)
        .expect(200);

      const jsonRes = await request(app.getHttpServer())
        .get('/api/docs-json')
        .set('Authorization', auth)
        .expect(200);
      expect(jsonRes.body.info?.title).toBe('SWYP API');
    });

    it('Swagger 외의 일반 엔드포인트는 Basic Auth에 막히지 않는다', async () => {
      await request(app.getHttpServer())
        .get('/')
        .expect(200)
        .expect('Hello World!');
    });
  });

  describe('운영 환경에서 SWAGGER_USER/SWAGGER_PASSWORD가 없으면 접근을 차단한다', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
      app = await createTestApp({
        swagger: { user: '', password: '', nodeEnv: 'production' },
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('Swagger 경로는 503 SWAGGER_NOT_CONFIGURED로 응답하고 일반 경로는 정상 동작한다', async () => {
      for (const path of ['/api/docs', '/api/docs-json', '/api/docs-yaml']) {
        await request(app.getHttpServer()).get(path).expect(503).expect({
          code: 'SWAGGER_NOT_CONFIGURED',
          message: 'Swagger 인증 정보가 설정되지 않았습니다.',
        });
      }

      await request(app.getHttpServer())
        .get('/')
        .expect(200)
        .expect('Hello World!');
    });
  });

  describe('운영 환경에서도 allowPublic(SWAGGER_PUBLIC=true)이면 인증 없이 열린다', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createTestApp({
        swagger: {
          user: 'swyp-admin',
          password: 'super-secret:password',
          nodeEnv: 'production',
          allowPublic: true,
        },
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('GET /api/docs 와 /api/docs-json 이 인증 없이 200을 반환한다', async () => {
      await request(app.getHttpServer()).get('/api/docs').expect(200);
      await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    });
  });
});
