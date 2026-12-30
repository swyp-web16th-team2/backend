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
      expect(res.body.components?.securitySchemes?.moit_session).toEqual({
        type: 'apiKey',
        in: 'cookie',
        name: 'moit_session',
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

    it('모든 엔드포인트의 에러 스키마·통신 실패 가이드·DTO/요청 메타데이터 및 operation 계약이 일관되게 생성된다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);

      const doc = res.body as {
        info?: { description?: string };
        tags?: Array<{ name: string; description?: string }>;
        components?: {
          securitySchemes?: Record<string, Record<string, unknown>>;
          schemas?: Record<string, Record<string, unknown>>;
        };
        paths?: Record<
          string,
          Record<
            string,
            {
              security?: Array<Record<string, string[]>>;
              parameters?: Array<{ name?: string; in?: string }>;
              requestBody?: {
                content?: Record<string, { schema?: Record<string, unknown> }>;
              };
              responses?: Record<
                string,
                {
                  headers?: Record<
                    string,
                    { description?: string; schema?: { example?: unknown } }
                  >;
                  content?: Record<
                    string,
                    {
                      schema?: Record<string, unknown>;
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
      expect(infoDescription).toContain('6회차');
      expect(infoDescription).toContain('5,242,880');
      expect(infoDescription).toContain('자동으로 호출하지 마세요');

      expect(doc.components?.securitySchemes?.kakao_admin_key).toEqual({
        type: 'apiKey',
        in: 'header',
        name: 'Authorization',
        description:
          '카카오 웹훅 어드민 키 인증 헤더 (접두사 `KakaoAK ` 포함 입력, 예: `KakaoAK <KAKAO_ADMIN_KEY>`)',
      });

      const tagNames = (doc.tags ?? []).map((tag) => tag.name);
      expect(tagNames).toEqual(
        expect.arrayContaining([
          'Space',
          'Place',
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
      expect(schemas.MeMeetingDto).toBeDefined();
      expect(schemas.LoginSpaceResponseDto).toBeDefined();
      expect(schemas.LoginSpaceMeetingDto).toBeDefined();
      expect(schemas.MyInputStartingPointDto).toBeDefined();
      expect(schemas.MyInputProposedPlaceDto).toBeDefined();

      expect(schemas.SpaceCandidatesResponseDto).toBeDefined();
      expect(schemas.SpaceVotingStartResponseDto).toBeDefined();
      expect(schemas.PlaceCandidateDto).toMatchObject({
        properties: {
          sourceType: { enum: ['USER', 'AI'] },
          voteCount: { type: 'integer', minimum: 0, nullable: true },
          isLeading: { type: 'boolean' },
          proposerNicknames: { type: 'array', items: { type: 'string' } },
          proposerCount: { type: 'integer', minimum: 0 },
          displayAddress: {
            type: 'string',
            nullable: true,
            description: expect.stringContaining('법정동'),
          },
          categoryGroup: {
            type: 'string',
            nullable: true,
            enum: ['STATION', 'FOOD', 'CAFE', 'BAR', 'PLAY'],
          },
          subwayLines: {
            type: 'array',
            maxItems: 4,
            description: expect.stringContaining('1.5km'),
            uniqueItems: true,
            items: { type: 'string' },
          },
        },
      });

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

      const nullableObjectChecks: Array<{
        schemaName: string;
        propName: string;
        refTarget: string;
      }> = [
        {
          schemaName: 'MeResponseDto',
          propName: 'meeting',
          refTarget: 'MeMeetingDto',
        },
        {
          schemaName: 'MyInputResponseDto',
          propName: 'startingPoint',
          refTarget: 'MyInputStartingPointDto',
        },
        {
          schemaName: 'MyInputResponseDto',
          propName: 'proposedPlace',
          refTarget: 'MyInputProposedPlaceDto',
        },
      ];
      for (const { schemaName, propName, refTarget } of nullableObjectChecks) {
        const schemaObj = schemas[schemaName] as {
          required?: string[];
          properties?: Record<string, Record<string, unknown>>;
        };
        expect(schemaObj.required).toContain(propName);
        const propSchema = schemaObj.properties?.[propName];
        expect(propSchema?.type).toBeUndefined();
        expect(propSchema?.nullable).toBe(true);
        expect(propSchema?.anyOf).toEqual([
          { $ref: `#/components/schemas/${refTarget}` },
          { type: 'object', nullable: true, enum: [null] },
        ]);
      }

      for (const [dtoName, propName] of [
        ['MeProfileDto', 'photoUrl'],
        ['SpaceHostProfileDto', 'photoUrl'],
        ['SpaceProfileListItemDto', 'photoUrl'],
      ] as const) {
        const dtoProps = (
          schemas[dtoName] as {
            properties?: Record<string, Record<string, unknown>>;
          }
        )?.properties;
        expect(dtoProps?.[propName]).toMatchObject({
          type: 'string',
          format: 'uri',
          nullable: true,
        });
      }

      for (const [dtoName, propNames] of [
        ['MeMeetingDto', ['expectedMembers', 'currentMembers']],
        ['SpaceMeetingSummaryDto', ['expectedMembers', 'currentMembers']],
        ['LoginSpaceMeetingDto', ['expectedMembers', 'currentMembers']],
        ['SpaceInvitationMeetingDto', ['expectedMembers', 'currentMembers']],
        ['MeetingInputProgressDto', ['expectedMembers', 'completedMembers']],
        ['SpaceHistoryItemDto', ['expectedMembers', 'participantCount']],
      ] as const) {
        const dtoProps = (
          schemas[dtoName] as {
            properties?: Record<string, Record<string, unknown>>;
          }
        )?.properties;
        for (const propName of propNames) {
          expect(dtoProps?.[propName]?.type).toBe('integer');
        }
      }

      for (const dtoName of [
        'MeMeetingDto',
        'SpaceMeetingSummaryDto',
        'LoginSpaceMeetingDto',
        'SpaceInvitationMeetingDto',
      ]) {
        const dtoProps = (
          schemas[dtoName] as {
            properties?: Record<string, Record<string, unknown>>;
          }
        )?.properties;
        expect(dtoProps?.createdAt).toMatchObject({
          type: 'string',
          format: 'date-time',
        });
        for (const field of ['sharedAt', 'votingAutoStartAt']) {
          expect(dtoProps?.[field]).toMatchObject({
            type: 'string',
            format: 'date-time',
            nullable: true,
          });
        }
      }

      const paths = doc.paths ?? {};
      const realOperations: Array<{
        path: string;
        method: 'get' | 'post' | 'put' | 'patch' | 'delete';
        expectedStatuses: string[];
        expectedErrorCodes: string[];
        rateLimit?: number;
        setsCookieOnSuccess?: boolean;
        authProtected?: boolean;
      }> = [
        {
          path: '/',
          method: 'get',
          expectedStatuses: ['200', '500'],
          expectedErrorCodes: ['INTERNAL_SERVER_ERROR'],
        },
        {
          path: '/health',
          method: 'get',
          expectedStatuses: ['200', '503'],
          expectedErrorCodes: [],
        },
        {
          path: '/api/me',
          method: 'get',
          expectedStatuses: ['200', '401', '500', '503'],
          expectedErrorCodes: ['UNAUTHENTICATED', 'INTERNAL_SERVER_ERROR'],
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/me',
          method: 'patch',
          expectedStatuses: ['200', '400', '401', '409', '429', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'UNAUTHENTICATED',
            'NICKNAME_TAKEN',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/session',
          method: 'delete',
          expectedStatuses: ['204', '500', '503'],
          expectedErrorCodes: ['INTERNAL_SERVER_ERROR'],
        },
        {
          path: '/api/nicknames/random',
          method: 'get',
          expectedStatuses: ['200', '400', '404', '429', '500'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'SPACE_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
        },
        {
          path: '/api/spaces',
          method: 'post',
          expectedStatuses: ['201', '400', '429', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 10,
          setsCookieOnSuccess: true,
        },
        {
          path: '/api/spaces/{roomId}',
          method: 'get',
          expectedStatuses: ['200', '400', '404', '429', '500'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'SPACE_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
        },
        {
          path: '/api/spaces/{roomId}',
          method: 'patch',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'SPACE_NOT_FOUND',
            'MEETING_NOT_FOUND',
            'MEETING_ALREADY_ENDED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/profiles',
          method: 'get',
          expectedStatuses: ['200', '400', '404', '429', '500'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'SPACE_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
        },
        {
          path: '/api/spaces/{roomId}/profiles',
          method: 'post',
          expectedStatuses: ['201', '400', '404', '409', '429', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'SPACE_NOT_FOUND',
            'SPACE_FULL',
            'NICKNAME_TAKEN',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
        },
        {
          path: '/api/spaces/{roomId}/session',
          method: 'post',
          expectedStatuses: ['200', '400', '401', '404', '429', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'INVALID_PIN',
            'SPACE_NOT_FOUND',
            'PIN_ATTEMPTS_EXCEEDED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
        },
        {
          path: '/api/spaces/{roomId}/my-input',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/my-input',
          method: 'put',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'MEETING_INPUT_CLOSED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/history',
          method: 'get',
          expectedStatuses: ['200', '400', '401', '403', '429', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/inputs',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/candidates',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings/{meetingId}/voting/ballot',
          method: 'put',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'INVALID_VOTING_SELECTION',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'VOTING_INELIGIBLE_MEMBER',
            'MEETING_NOT_FOUND',
            'VOTING_NOT_OPEN',
            'VOTING_NO_CANDIDATES',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings/{meetingId}/voting/close',
          method: 'post',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'MEETING_NOT_FOUND',
            'VOTING_NOT_OPEN',
            'VOTING_NOT_ENOUGH_BALLOTS',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings/{meetingId}/voting/confirm',
          method: 'post',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'VOTING_CANDIDATE_NOT_WINNER',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'MEETING_NOT_FOUND',
            'VOTING_NOT_CLOSED',
            'VOTING_NO_WINNER',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings/{meetingId}/voting/start',
          method: 'post',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'MEETING_NOT_FOUND',
            'VOTING_NOT_ENOUGH_COMPLETED_INPUTS',
            'VOTING_INPUT_CHANGED',
            'VOTING_NO_CANDIDATES',
            'MEETING_VOTING_START_CLOSED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings',
          method: 'post',
          expectedStatuses: [
            '201',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'SPACE_NOT_FOUND',
            'MEETING_ALREADY_IN_PROGRESS',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/map',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/home',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/meetings/{meetingId}/end',
          method: 'post',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'HOST_ONLY_ACTION',
            'MEETING_NOT_FOUND',
            'MEETING_NOT_CONFIRMED',
            'MEETING_NOT_FINISHED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 10,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/share',
          method: 'get',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/spaces/{roomId}/share',
          method: 'post',
          expectedStatuses: [
            '200',
            '400',
            '401',
            '403',
            '404',
            '409',
            '429',
            '500',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'SPACE_ACCESS_DENIED',
            'MEETING_NOT_FOUND',
            'MEETING_SHARE_CLOSED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 20,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/places/nearby',
          method: 'get',
          expectedStatuses: ['200', '400', '401', '429', '500', '502', '503'],
          expectedErrorCodes: [
            'EXTERNAL_API_UNAVAILABLE',
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 30,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/places/search',
          method: 'get',
          expectedStatuses: ['200', '400', '401', '429', '500', '502', '503'],
          expectedErrorCodes: [
            'EXTERNAL_API_UNAVAILABLE',
            'VALIDATION_ERROR',
            'UNAUTHENTICATED',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 60,
          setsCookieOnSuccess: true,
          authProtected: true,
        },
        {
          path: '/api/uploads/profile-photo',
          method: 'post',
          expectedStatuses: [
            '201',
            '400',
            '413',
            '415',
            '429',
            '500',
            '502',
            '503',
          ],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'PAYLOAD_TOO_LARGE',
            'UNSUPPORTED_MEDIA_TYPE',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 10,
        },
        {
          path: '/api/bug-reports',
          method: 'post',
          expectedStatuses: ['201', '400', '429', '500'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'TOO_MANY_REQUESTS',
            'INTERNAL_SERVER_ERROR',
          ],
          rateLimit: 10,
        },
        {
          path: '/api/webhooks/kakao-share',
          method: 'post',
          expectedStatuses: ['200', '400', '401', '404', '409', '500', '503'],
          expectedErrorCodes: [
            'VALIDATION_ERROR',
            'BAD_REQUEST',
            'KAKAO_WEBHOOK_UNAUTHORIZED',
            'MEETING_NOT_FOUND',
            'MEETING_SHARE_CLOSED',
            'INTERNAL_SERVER_ERROR',
          ],
        },
      ];

      const listedActualOps = Object.entries(paths)
        .filter(([p]) => p !== '/api/swagger-test/zod')
        .flatMap(([p, methods]) => Object.keys(methods).map((m) => `${m} ${p}`))
        .sort();
      expect(listedActualOps).toEqual(
        realOperations.map((op) => `${op.method} ${op.path}`).sort(),
      );

      for (const spec of realOperations) {
        const op = paths[spec.path]?.[spec.method];
        expect(op).toBeDefined();
        const responses = op?.responses ?? {};
        expect(Object.keys(responses).sort()).toEqual(
          [...spec.expectedStatuses].sort(),
        );

        const collectedCodes = new Set<string>();
        for (const [status, response] of Object.entries(responses)) {
          const statusCode = Number(status);
          if (
            statusCode < 400 ||
            (spec.path === '/health' && statusCode === 503)
          ) {
            continue;
          }
          const jsonContent = response.content?.['application/json'];
          expect(jsonContent?.schema?.$ref).toBe(
            '#/components/schemas/ErrorResponseDto',
          );

          const values: Array<{ code?: string; message?: string }> = [];
          if (jsonContent?.example !== undefined) {
            values.push(
              jsonContent.example as { code?: string; message?: string },
            );
          }
          if (jsonContent?.examples !== undefined) {
            for (const entry of Object.values(jsonContent.examples)) {
              if (entry.value !== undefined) {
                values.push(entry.value as { code?: string; message?: string });
              }
            }
          }
          expect(values.length).toBeGreaterThan(0);
          for (const val of values) {
            expect(typeof val.code).toBe('string');
            expect(typeof val.message).toBe('string');
            if (val.code) {
              collectedCodes.add(val.code);
            }
          }
        }
        expect([...collectedCodes].sort()).toEqual(
          [...spec.expectedErrorCodes].sort(),
        );

        const successStatus = spec.expectedStatuses.find((s) =>
          ['200', '201', '204'].includes(s),
        )!;
        const successResponse = responses[successStatus];

        if (spec.rateLimit !== undefined) {
          expect(
            successResponse?.headers?.['X-RateLimit-Limit']?.schema?.example,
          ).toBe(spec.rateLimit);
          expect(
            successResponse?.headers?.['X-RateLimit-Remaining']?.schema
              ?.example,
          ).toBe(spec.rateLimit - 1);
          const rateLimit429 = responses['429'];
          expect(rateLimit429?.headers?.['Retry-After']).toBeDefined();
          expect(
            rateLimit429?.headers?.['X-RateLimit-Limit']?.schema?.example,
          ).toBe(spec.rateLimit);
          expect(
            rateLimit429?.headers?.['X-RateLimit-Remaining'],
          ).toBeDefined();
        } else {
          expect(
            successResponse?.headers?.['X-RateLimit-Limit'],
          ).toBeUndefined();
          expect(responses['429']).toBeUndefined();
        }

        if (spec.setsCookieOnSuccess) {
          expect(successResponse?.headers?.['Set-Cookie']).toBeDefined();
        }

        if (spec.authProtected) {
          expect(op?.security).toEqual([{ moit_session: [] }]);
          const unauth401 = responses['401'];
          expect(unauth401?.headers?.['Set-Cookie']).toBeDefined();
          const unauthExamples =
            unauth401?.content?.['application/json']?.examples ?? {};
          const messages = Object.values(unauthExamples).map(
            (entry) => (entry.value as { message?: string })?.message,
          );
          expect(messages).toEqual(
            expect.arrayContaining([
              '인증이 필요합니다.',
              '세션이 만료되었거나 유효하지 않습니다.',
            ]),
          );
        }
      }

      expect(
        paths['/']?.get?.responses?.['200']?.content?.['text/html'],
      ).toBeDefined();
      expect(
        paths['/']?.get?.responses?.['200']?.content?.['application/json'],
      ).toBeUndefined();
      expect(
        paths['/']?.get?.responses?.['500']?.content?.['application/json'],
      ).toBeDefined();

      expect(
        paths['/api/session']?.delete?.responses?.['204']?.content,
      ).toBeUndefined();
      const logoutClearCookie =
        paths['/api/session']?.delete?.responses?.['204']?.headers?.[
          'Set-Cookie'
        ];
      expect(logoutClearCookie?.description).not.toContain('Max-Age=0');
      expect(logoutClearCookie?.description).toContain('Expires');

      expect(
        paths['/health']?.get?.responses?.['503']?.content?.['application/json']
          ?.schema,
      ).toMatchObject({
        type: 'object',
        properties: {
          status: { enum: ['degraded'] },
          db: { enum: ['up', 'down'] },
          redis: { enum: ['up', 'down'] },
        },
      });

      const webhookOp = paths['/api/webhooks/kakao-share']?.post;
      expect(webhookOp?.security).toEqual([{ kakao_admin_key: [] }]);
      expect(
        (webhookOp?.parameters ?? []).some(
          (param) =>
            param.in === 'header' &&
            param.name?.toLowerCase() === 'authorization',
        ),
      ).toBe(false);
      const webhookContent = webhookOp?.requestBody?.content ?? {};
      expect(webhookContent['application/json']).toBeDefined();
      expect(webhookContent['application/x-www-form-urlencoded']).toBeDefined();

      expect(
        Object.keys(
          paths['/api/spaces/{roomId}/my-input']?.get?.responses?.['200']
            ?.content?.['application/json']?.examples ?? {},
        ),
      ).toEqual(
        expect.arrayContaining([
          'notSubmittedYet',
          'completedWithPlace',
          'completedPlaceSkipped',
        ]),
      );
      expect(
        Object.keys(
          paths['/api/spaces/{roomId}/my-input']?.put?.responses?.['200']
            ?.content?.['application/json']?.examples ?? {},
        ),
      ).toEqual(
        expect.arrayContaining(['savedWithPlace', 'savedPlaceSkipped']),
      );
      expect(
        Object.keys(
          paths['/api/spaces/{roomId}/share']?.post?.responses?.['200']
            ?.content?.['application/json']?.examples ?? {},
        ),
      ).toEqual(
        expect.arrayContaining([
          'memberBeforeHostShare',
          'hostFirstShareInCollecting',
          'alreadyShared',
          'votingWithoutPriorShare',
        ]),
      );
      expect(
        Object.keys(
          paths['/api/spaces/{roomId}/history']?.get?.responses?.['200']
            ?.content?.['application/json']?.examples ?? {},
        ),
      ).toEqual(expect.arrayContaining(['withHistory', 'emptyHistory']));

      const createSpaceSchema = paths['/api/spaces']?.post?.requestBody
        ?.content?.['application/json']?.schema as {
        example?: Record<string, unknown>;
        properties?: Record<
          string,
          { description?: string; example?: unknown }
        >;
      };
      expect(createSpaceSchema?.example).toBeDefined();
      expect(
        createSpaceSchema?.properties?.spaceName?.description,
      ).toBeTruthy();
      expect(createSpaceSchema?.properties?.spaceName?.example).toBe(
        '강남번개',
      );
      expect(
        createSpaceSchema?.properties?.scheduledAt?.description,
      ).toBeTruthy();
      expect(createSpaceSchema?.properties?.expectedMembers?.example).toBe(4);

      const myInputSchema = paths['/api/spaces/{roomId}/my-input']?.put
        ?.requestBody?.content?.['application/json']?.schema as {
        example?: Record<string, unknown>;
        properties?: Record<
          string,
          { description?: string; example?: unknown }
        >;
      };
      expect(myInputSchema?.example).toBeDefined();
      expect(myInputSchema?.properties?.tastes?.description).toBeTruthy();
      expect(myInputSchema?.properties?.tastes?.example).toEqual([
        '맛집',
        '카페',
        '야경',
      ]);
      expect(
        myInputSchema?.properties?.proposedPlace?.description,
      ).toBeTruthy();

      const myInputPutDesc =
        (
          paths['/api/spaces/{roomId}/my-input']?.put as
            { description?: string } | undefined
        )?.description ?? '';
      expect(myInputPutDesc).not.toContain('// 건너뛰기');
      expect(myInputPutDesc).toContain('externalPlaceId: null');

      const placesSearchOp = paths['/api/places/search']?.get;
      const placesSearch503 = placesSearchOp?.responses?.['503'] as
        { description?: string } | undefined;
      expect(placesSearch503?.description).toContain('KAKAO_REST_API_KEY');
      expect(placesSearch503?.description).not.toContain('PIN_PEPPER');
      const pageParam = (
        placesSearchOp?.parameters as
          | Array<{
              name: string;
              schema?: {
                type?: string;
                minimum?: number;
                maximum?: number;
                default?: number;
              };
            }>
          | undefined
      )?.find((p) => p.name === 'page');
      expect(pageParam?.schema).toMatchObject({
        type: 'integer',
        minimum: 1,
        maximum: 45,
        default: 1,
      });

      const patchMeSchema = paths['/api/me']?.patch?.requestBody?.content?.[
        'application/json'
      ]?.schema as {
        properties?: Record<string, { description?: string }>;
      };
      expect(patchMeSchema?.properties?.photoUrl?.description).toContain(
        '기존 사진 유지',
      );

      const spaceSettingsSchema = doc.components?.schemas?.[
        'SpaceSettingsResponseDto'
      ] as {
        required?: string[];
        properties?: Record<string, { nullable?: boolean; anyOf?: unknown[] }>;
      };
      expect(spaceSettingsSchema?.required).toContain('meeting');
      expect(spaceSettingsSchema?.properties?.meeting?.nullable).toBe(true);
      expect(
        Array.isArray(spaceSettingsSchema?.properties?.meeting?.anyOf),
      ).toBe(true);

      const docDescription = doc.info?.description ?? '';
      expect(docDescription).toContain('HOST_ONLY_ACTION');
      expect(docDescription).toContain('MEETING_ALREADY_ENDED');
      expect(docDescription).toContain('CSRF_ORIGIN_DENIED');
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
