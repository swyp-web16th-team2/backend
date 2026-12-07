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
        description:
          '스페이스 참여자 세션 쿠키 (HttpOnly · Path=/api · 브라우저 요청 시 credentials: "include" 필수)',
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

    it('모든 엔드포인트의 에러 스키마·통신 실패 가이드·DTO/요청 메타데이터가 일관되게 생성된다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);

      const doc = res.body as {
        info?: { description?: string };
        tags?: Array<{ name: string; description?: string }>;
        components?: { schemas?: Record<string, Record<string, unknown>> };
        paths?: Record<
          string,
          Record<
            string,
            {
              requestBody?: {
                content?: Record<string, { schema?: Record<string, unknown> }>;
              };
              responses?: Record<
                string,
                {
                  content?: Record<
                    string,
                    {
                      schema?: { $ref?: string };
                      example?: unknown;
                      examples?: Record<string, { value?: unknown }>;
                    }
                  >;
                }
              >;
            }
          >
        >;
      };

      const infoDescription = doc.info?.description ?? '';
      expect(infoDescription).toContain('VALIDATION_ERROR');
      expect(infoDescription).toContain('INTERNAL_SERVER_ERROR');
      expect(infoDescription).toContain('5xx 마스킹 정책');
      expect(infoDescription).toContain('통신 실패');
      expect(infoDescription).toContain('Access-Control-Expose-Headers');
      expect(infoDescription).toContain('kakao:share:subscribe');
      expect(infoDescription).toContain('kakao:share:success');

      const tagNames = (doc.tags ?? []).map((tag) => tag.name);
      expect(tagNames).toEqual(
        expect.arrayContaining([
          'Space',
          'Auth',
          'Upload',
          'Webhook',
          'Health',
          'App',
        ]),
      );
      for (const tag of doc.tags ?? []) {
        expect(typeof tag.description).toBe('string');
        expect((tag.description ?? '').length).toBeGreaterThan(0);
      }

      const schemas = doc.components?.schemas ?? {};
      expect(schemas.ErrorResponseDto).toBeDefined();
      expect(schemas.ErrorDetailDto).toBeDefined();

      const webhookResponseProps = (
        schemas.KakaoShareWebhookResponseDto as {
          properties?: Record<string, { type?: string; nullable?: boolean }>;
        }
      )?.properties;
      for (const field of [
        'meetingId',
        'sharedAt',
        'votingAutoStartAt',
        'chatType',
      ]) {
        expect(webhookResponseProps?.[field]).toMatchObject({
          type: 'string',
          nullable: true,
        });
      }

      const paths = doc.paths ?? {};
      for (const [pathKey, methods] of Object.entries(paths)) {
        if (pathKey === '/api/swagger-test/zod') {
          continue;
        }
        for (const operation of Object.values(methods)) {
          for (const [status, response] of Object.entries(
            operation.responses ?? {},
          )) {
            const statusCode = Number(status);
            if (
              Number.isNaN(statusCode) ||
              statusCode < 400 ||
              (pathKey === '/health' && statusCode === 503)
            ) {
              continue;
            }
            const jsonContent = response.content?.['application/json'];
            expect(jsonContent?.schema?.$ref).toBe(
              '#/components/schemas/ErrorResponseDto',
            );
            const hasExample =
              jsonContent?.example !== undefined ||
              (jsonContent?.examples !== undefined &&
                Object.keys(jsonContent.examples).length > 0);
            expect(hasExample).toBe(true);
          }
        }
      }

      const join409Examples =
        paths['/api/spaces/{roomId}/profiles']?.post?.responses?.['409']
          ?.content?.['application/json']?.examples ?? {};
      const join409Codes = Object.values(join409Examples).map(
        (entry) => (entry.value as { code?: string })?.code,
      );
      expect(join409Codes).toEqual(
        expect.arrayContaining([
          'SPACE_FULL',
          'NICKNAME_TAKEN',
          'MEETING_JOIN_CLOSED',
        ]),
      );

      const login429Examples =
        paths['/api/spaces/{roomId}/session']?.post?.responses?.['429']
          ?.content?.['application/json']?.examples ?? {};
      const login429Codes = Object.values(login429Examples).map(
        (entry) => (entry.value as { code?: string })?.code,
      );
      expect(login429Codes).toEqual(
        expect.arrayContaining(['PIN_ATTEMPTS_EXCEEDED', 'TOO_MANY_REQUESTS']),
      );

      for (const status of ['502', '503']) {
        const uploadErrExample = paths['/api/uploads/profile-photo']?.post
          ?.responses?.[status]?.content?.['application/json']?.example as
          { code?: string } | undefined;
        expect(uploadErrExample?.code).toBe('INTERNAL_SERVER_ERROR');
      }

      const webhookContent =
        paths['/api/webhooks/kakao-share']?.post?.requestBody?.content ?? {};
      expect(webhookContent['application/json']).toBeDefined();
      expect(webhookContent['application/x-www-form-urlencoded']).toBeDefined();

      const createSpaceProps = (
        paths['/api/spaces']?.post?.requestBody?.content?.['application/json']
          ?.schema as {
          properties?: Record<
            string,
            { description?: string; example?: unknown }
          >;
        }
      )?.properties;
      expect(createSpaceProps?.spaceName?.description).toBeTruthy();
      expect(createSpaceProps?.spaceName?.example).toBe('강남번개');
      expect(createSpaceProps?.scheduledAt?.description).toBeTruthy();
      expect(createSpaceProps?.expectedMembers?.example).toBe(4);

      const myInputProps = (
        paths['/api/spaces/{roomId}/my-input']?.put?.requestBody?.content?.[
          'application/json'
        ]?.schema as {
          properties?: Record<
            string,
            { description?: string; example?: unknown }
          >;
        }
      )?.properties;
      expect(myInputProps?.tastes?.description).toBeTruthy();
      expect(myInputProps?.tastes?.example).toEqual(['맛집', '카페', '야경']);
      expect(myInputProps?.proposedPlace?.description).toBeTruthy();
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
