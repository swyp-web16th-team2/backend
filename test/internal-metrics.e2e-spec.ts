import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  InternalMetricsRepository,
  type MetricsReport,
} from '../src/internal-metrics/internal-metrics.repository.js';
import { setupApp } from '../src/setup-app.js';

const route = '/api/internal/test-metrics';
const user = 'tester';
const password = 'test-password-16';

describe('실사용 지표 대시보드 (e2e)', () => {
  let app: INestApplication<App>;
  const total = {
    created: 4,
    confirmed: 2,
    pending: 2,
    medianMinutes: 12,
    votingInProgress: 1,
    voters: 5,
    ballots: 3,
  };
  const read = vi.fn<InternalMetricsRepository['read']>();

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(InternalMetricsRepository)
      .useValue({ read })
      .compile();
    app = module.createNestApplication();
    setupApp(app, { trustProxyEnv: 'loopback' });
    await app.init();
  });

  beforeEach(() => {
    vi.stubEnv('METRICS_DASHBOARD_USER', user);
    vi.stubEnv('METRICS_DASHBOARD_PASSWORD', password);
    const report: MetricsReport = {
      refreshedAt: new Date('2026-01-04T10:00:00Z'),
      total,
      days: [{ date: '2026-01-02', ...total }],
    };
    read.mockReset().mockResolvedValue(report);
  });

  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => app.close());

  it.each([undefined, '123456789012345'])(
    '자격 증명이 없거나 16자 미만이면 경로를 닫는다 (%s)',
    async (configuredPassword) => {
      vi.stubEnv('METRICS_DASHBOARD_PASSWORD', configuredPassword);
      await request(app.getHttpServer())
        .get(route)
        .auth(user, password)
        .expect('Cache-Control', 'private, no-store')
        .expect(404);
      expect(read).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, 'invalid'])(
    '유효한 자격 증명을 요구한다 (%s)',
    async (credential) => {
      const req = request(app.getHttpServer()).get(route);
      if (credential) req.auth(user, credential);
      await req
        .expect('WWW-Authenticate', 'Basic realm="SWYP Test Metrics"')
        .expect(401);
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('운영 모드에서는 신뢰된 프록시가 표시한 HTTPS 연결을 요구한다', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const server = app.getHttpServer();
    await request(server).get(route).auth(user, password).expect(403);
    expect(read).not.toHaveBeenCalled();
    await request(server)
      .get(route)
      .set('X-Forwarded-Proto', 'https')
      .auth(user, password)
      .expect(200);
  });

  it('인증 후 지정한 날짜의 요약과 일별 수치를 HTML로 표시한다', async () => {
    const { text } = await request(app.getHttpServer())
      .get(route)
      .query({ start: '2026-01-02', end: '2026-01-04' })
      .auth(user, password)
      .expect('Cache-Control', 'private, no-store')
      .expect('Content-Type', /html/)
      .expect(200);
    expect(read).toHaveBeenCalledWith('2026-01-02', '2026-01-04');
    expect(text).toContain('장소 확정률');
    expect(text).toContain('50%');
    expect(text).toContain('12분');
    expect(text).toContain('60%');
    expect(text).toContain('2026-01-02');
  });

  it.each([
    ['2026-02-30', '2026-03-01'],
    ['2026-01-03', '2026-01-02'],
    ['2026-01-01', '2026-02-01'],
    ['<script>alert(1)</script>', '2026-01-03'],
  ])('잘못된 범위를 거부한다 (%s, %s)', async (start, end) => {
    const { text } = await request(app.getHttpServer())
      .get(route)
      .query({ start, end })
      .auth(user, password)
      .expect(400);
    expect(text).not.toContain('<script>');
    expect(read).not.toHaveBeenCalled();
  });
});
