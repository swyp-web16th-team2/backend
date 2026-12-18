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
  const sessionHeader = headers.find((h) => h.startsWith('moit_session='));
  expect(sessionHeader).toBeDefined();
  return sessionHeader ?? '';
}

describe.skipIf(!isLocalDb)('Bug Report API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdReportIds: string[] = [];
  const createdSpaceIds: string[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      const prefixes = ['space-create', 'bug-report-create'];
      await redis.del(
        ...prefixes.flatMap((prefix) => [
          `ratelimit:${prefix}:127.0.0.1`,
          `ratelimit:${prefix}:::1`,
        ]),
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

  const originalWebhookUrl = process.env.DISCORD_BUG_REPORT_WEBHOOK_URL;
  const originalDashboardUser = process.env.METRICS_DASHBOARD_USER;
  const originalDashboardPassword = process.env.METRICS_DASHBOARD_PASSWORD;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalWebhookUrl === undefined) {
      delete process.env.DISCORD_BUG_REPORT_WEBHOOK_URL;
    } else {
      process.env.DISCORD_BUG_REPORT_WEBHOOK_URL = originalWebhookUrl;
    }
    if (originalDashboardUser === undefined) {
      delete process.env.METRICS_DASHBOARD_USER;
    } else {
      process.env.METRICS_DASHBOARD_USER = originalDashboardUser;
    }
    if (originalDashboardPassword === undefined) {
      delete process.env.METRICS_DASHBOARD_PASSWORD;
    } else {
      process.env.METRICS_DASHBOARD_PASSWORD = originalDashboardPassword;
    }
    await clearRateLimits();
    if (createdReportIds.length > 0) {
      await prisma.bugReport.deleteMany({
        where: { id: { in: createdReportIds.splice(0) } },
      });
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

  it('비로그인 상태에서 content만 보내도 201로 저장되고 응답에는 id와 createdAt만 반환된다', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .set(
        'User-Agent',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      )
      .send({
        content: '  공유하기 버튼을 눌러도 카카오톡 공유가 안 열려요  ',
      })
      .expect(201);

    createdReportIds.push(res.body.id as string);

    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id']);
    expect(res.body.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(Number.isNaN(Date.parse(res.body.createdAt as string))).toBe(false);
    expect(res.headers['x-ratelimit-limit']).toBe('10');
    expect(res.headers['x-ratelimit-remaining']).toBe('9');

    const stored = await prisma.bugReport.findUnique({
      where: { id: res.body.id as string },
    });
    expect(stored).not.toBeNull();
    expect(stored?.content).toBe(
      '공유하기 버튼을 눌러도 카카오톡 공유가 안 열려요',
    );
    expect(stored?.pagePath).toBeNull();
    expect(stored?.roomId).toBeNull();
    expect(stored?.meetingId).toBeNull();
    expect(stored?.profileId).toBeNull();
    expect(stored?.userAgent).toBe(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    );
  });

  it('로그인 세션 쿠키와 선택 메타데이터(pagePath, roomId, meetingId)가 있으면 함께 저장하되 응답에는 노출하지 않는다', async () => {
    const spaceRes = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '오류제보방',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname: '제보자', pin: '1234' },
      })
      .expect(201);

    const spaceId = spaceRes.body.spaceId as string;
    const meetingId = spaceRes.body.meeting.id as string;
    createdSpaceIds.push(spaceId);

    const cookie = extractSessionHeader(spaceRes.headers['set-cookie']);
    const meRes = await request(app.getHttpServer())
      .get('/api/me')
      .set('Cookie', cookie)
      .expect(200);
    const profileId = meRes.body.profile.id as string;
    const pagePath = `/space/voting/${spaceId}/progress/${meetingId}`;

    const res = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .set('Cookie', cookie)
      .set('User-Agent', 'KakaoTalkInApp/1.0')
      .send({
        content: '투표 버튼을 눌러도 다음 화면으로 안 넘어가요',
        pagePath,
        roomId: spaceId.toUpperCase(),
        meetingId: meetingId.toUpperCase(),
      })
      .expect(201);

    createdReportIds.push(res.body.id as string);

    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id']);

    const stored = await prisma.bugReport.findUnique({
      where: { id: res.body.id as string },
    });
    expect(stored).not.toBeNull();
    expect(stored?.content).toBe(
      '투표 버튼을 눌러도 다음 화면으로 안 넘어가요',
    );
    expect(stored?.pagePath).toBe(pagePath);
    expect(stored?.roomId).toBe(spaceId);
    expect(stored?.meetingId).toBe(meetingId);
    expect(stored?.profileId).toBe(profileId);
    expect(stored?.userAgent).toBe('KakaoTalkInApp/1.0');
  });

  it('만료되거나 무효한 moit_session 쿠키가 들어와도 401 없이 익명으로 제보를 저장한다', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .set('Cookie', 'moit_session=invalid-or-expired-token')
      .send({
        content: '세션이 만료돼서 화면이 멈췄어요',
        pagePath:
          '/space/invitation/550e8400-e29b-41d4-a716-446655440000/form/profile',
      })
      .expect(201);

    createdReportIds.push(res.body.id as string);

    const stored = await prisma.bugReport.findUnique({
      where: { id: res.body.id as string },
    });
    expect(stored?.profileId).toBeNull();
    expect(stored?.content).toBe('세션이 만료돼서 화면이 멈췄어요');
  });

  it('content가 비어있거나 2,000자를 초과하거나 UUID 형식이 잘못되면 400 VALIDATION_ERROR를 반환한다', async () => {
    const emptyRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({ content: '   ' })
      .expect(400);
    expect(emptyRes.body.code).toBe('VALIDATION_ERROR');
    expect(emptyRes.body.details).toEqual([
      { field: 'content', reason: '오류 제보 내용을 입력해 주세요.' },
    ]);

    const tooLongRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({ content: '가'.repeat(2001) })
      .expect(400);
    expect(tooLongRes.body.code).toBe('VALIDATION_ERROR');
    expect(tooLongRes.body.details).toEqual([
      {
        field: 'content',
        reason: '오류 제보 내용은 2,000자 이하로 입력해 주세요.',
      },
    ]);

    const badUuidRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({ content: '정상 내용', roomId: 'not-a-uuid' })
      .expect(400);
    expect(badUuidRes.body.code).toBe('VALIDATION_ERROR');
    expect(badUuidRes.body.details).toEqual([
      { field: 'roomId', reason: 'roomId는 올바른 UUID 형식이어야 합니다.' },
    ]);
  });

  it('분당 10회를 초과해 오류 제보를 요청하면 429 TOO_MANY_REQUESTS를 반환한다', async () => {
    for (let i = 0; i < 10; i++) {
      const okRes = await request(app.getHttpServer())
        .post('/api/bug-reports')
        .send({ content: `제보 ${i + 1}` })
        .expect(201);
      createdReportIds.push(okRes.body.id as string);
    }

    const throttled = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({ content: '11번째 제보' })
      .expect(429);

    expect(throttled.body.code).toBe('TOO_MANY_REQUESTS');
  });

  it('DISCORD_BUG_REPORT_WEBHOOK_URL이 설정되면 제보 저장 후 웹훅 알림을 전송하고, 웹훅이 실패해도 201로 저장된다', async () => {
    const webhookUrl = 'https://discord.com/api/webhooks/123456/test-token';
    process.env.DISCORD_BUG_REPORT_WEBHOOK_URL = webhookUrl;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockRejectedValueOnce(new Error('discord unavailable'));

    const okRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({
        content: '디스코드 알림 테스트',
        pagePath: '/space/create',
      })
      .expect(201);
    createdReportIds.push(okRes.body.id as string);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(webhookUrl);

    const failRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({
        content: '웹훅 실패 시에도 DB 저장은 유지',
      })
      .expect(201);
    createdReportIds.push(failRes.body.id as string);

    const stored = await prisma.bugReport.findUnique({
      where: { id: failRes.body.id as string },
    });
    expect(stored?.content).toBe('웹훅 실패 시에도 DB 저장은 유지');
  });

  it('접수된 오류 제보가 실사용 지표 대시보드(/api/internal/test-metrics)에서 실제 DB 기준으로 조회된다', async () => {
    process.env.METRICS_DASHBOARD_USER = 'tester';
    process.env.METRICS_DASHBOARD_PASSWORD = 'dashboard-secret-12';

    const uniqueMarker = `대시보드 검증 제보 ${Date.now()}`;
    const createRes = await request(app.getHttpServer())
      .post('/api/bug-reports')
      .send({
        content: uniqueMarker,
        pagePath: '/space/dashboard-check',
      })
      .expect(201);
    createdReportIds.push(createRes.body.id as string);

    const todayKst = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      dateStyle: 'short',
    }).format(new Date());

    const dashboardRes = await request(app.getHttpServer())
      .get('/api/internal/test-metrics')
      .query({ start: todayKst, end: todayKst })
      .auth('tester', 'dashboard-secret-12')
      .expect(200);

    const reportId = createRes.body.id as string;
    expect(dashboardRes.text).toContain('<h2>오류 제보</h2>');
    expect(dashboardRes.text).toContain(uniqueMarker);
    expect(dashboardRes.text).toContain('/space/dashboard-check');
    expect(dashboardRes.text).toContain(reportId);
    expect(dashboardRes.text).toContain(
      `data-bug-id="${reportId}" data-next-resolved="true"`,
    );

    const resolveRes = await request(app.getHttpServer())
      .post(`/api/internal/test-metrics/bug-reports/${reportId}/resolved`)
      .auth('tester', 'dashboard-secret-12')
      .send({ resolved: true })
      .expect(200);

    expect(resolveRes.body.resolved).toBe(true);
    expect(resolveRes.body.resolvedAt).toEqual(expect.any(String));

    const resolvedFilterRes = await request(app.getHttpServer())
      .get('/api/internal/test-metrics')
      .query({ start: todayKst, end: todayKst, status: 'resolved' })
      .auth('tester', 'dashboard-secret-12')
      .expect(200);

    expect(resolvedFilterRes.text).toContain(uniqueMarker);
    expect(resolvedFilterRes.text).toContain(
      `data-bug-id="${reportId}" data-next-resolved="false"`,
    );
    expect(resolvedFilterRes.text).not.toContain(
      '<span class="badge unresolved">',
    );

    const unresolvedFilterRes = await request(app.getHttpServer())
      .get('/api/internal/test-metrics')
      .query({ start: todayKst, end: todayKst, status: 'unresolved' })
      .auth('tester', 'dashboard-secret-12')
      .expect(200);

    expect(unresolvedFilterRes.text).not.toContain(uniqueMarker);

    await request(app.getHttpServer())
      .post(`/api/internal/test-metrics/bug-reports/${reportId}/resolved`)
      .auth('tester', 'dashboard-secret-12')
      .send({ resolved: false })
      .expect(200);

    const allReportsRes = await request(app.getHttpServer())
      .get('/api/internal/test-metrics')
      .query({ start: todayKst, end: todayKst, allReports: '1' })
      .auth('tester', 'dashboard-secret-12')
      .expect(200);

    expect(allReportsRes.text).toContain(uniqueMarker);
  });
});
