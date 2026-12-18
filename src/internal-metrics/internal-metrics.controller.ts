import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { isValidBasicAuth } from '../common/auth/basic-auth.js';
import { InternalMetricsRepository } from './internal-metrics.repository.js';
import { renderDashboard } from './internal-metrics.view.js';

const DAY_MS = 86_400_000;
const MAX_DAYS = 31;
const MIN_PASSWORD_LENGTH = 12;
const KST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'short',
});

function parseDate(value: unknown): number | null {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && isoDate(timestamp) === value
    ? timestamp
    : null;
}

function isoDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

@ApiExcludeController()
@Controller('internal/test-metrics')
export class InternalMetricsController {
  constructor(private readonly repository: InternalMetricsRepository) {}

  @Get()
  async getDashboard(
    @Req() req: Request,
    @Res() res: Response,
    @Query('start') startInput: unknown,
    @Query('end') endInput: unknown,
    @Query('allReports') allReportsInput: unknown,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = process.env.METRICS_DASHBOARD_USER;
    const password = process.env.METRICS_DASHBOARD_PASSWORD;

    if (
      !user ||
      user.includes(':') ||
      !password ||
      password.length < MIN_PASSWORD_LENGTH
    ) {
      res.sendStatus(404);
      return;
    }

    if (process.env.NODE_ENV === 'production' && !req.secure) {
      res.sendStatus(403);
      return;
    }

    if (!isValidBasicAuth(req.headers.authorization, user, password)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="SWYP Test Metrics"');
      res.sendStatus(401);
      return;
    }

    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    const today = KST.format(new Date());
    const defaultStart = isoDate(Date.parse(today) - 13 * DAY_MS);
    const start = startInput ?? defaultStart;
    const end = endInput ?? today;
    const from = parseDate(start);
    const to = parseDate(end);

    if (
      typeof start !== 'string' ||
      typeof end !== 'string' ||
      from === null ||
      to === null ||
      from > to ||
      to - from >= MAX_DAYS * DAY_MS ||
      end > today
    ) {
      res
        .status(400)
        .type('html')
        .send(
          renderDashboard({
            start: defaultStart,
            end: today,
            today,
            error: '오늘까지의 날짜 중 최대 31일을 선택해 주세요.',
          }),
        );
      return;
    }

    const showAllReports = allReportsInput === '1';
    const report = showAllReports
      ? await this.repository.read(start, end, { showAllReports: true })
      : await this.repository.read(start, end);
    res
      .type('html')
      .send(renderDashboard({ start, end, today, showAllReports, report }));
  }
}
