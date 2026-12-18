import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { isValidBasicAuth } from '../common/auth/basic-auth.js';
import {
  type BugReportStatusFilter,
  InternalMetricsRepository,
} from './internal-metrics.repository.js';
import { renderDashboard } from './internal-metrics.view.js';

const DAY_MS = 86_400_000;
const MAX_DAYS = 31;
const MIN_PASSWORD_LENGTH = 12;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'short',
});

function parseStatus(value: unknown): BugReportStatusFilter {
  if (value === 'unresolved' || value === 'resolved') {
    return value;
  }
  return 'all';
}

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

  private authorizeDashboard(req: Request, res: Response): boolean {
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
      return false;
    }

    if (process.env.NODE_ENV === 'production' && !req.secure) {
      res.sendStatus(403);
      return false;
    }

    if (!isValidBasicAuth(req.headers.authorization, user, password)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="SWYP Test Metrics"');
      res.sendStatus(401);
      return false;
    }

    return true;
  }

  @Get()
  async getDashboard(
    @Req() req: Request,
    @Res() res: Response,
    @Query('start') startInput: unknown,
    @Query('end') endInput: unknown,
    @Query('allReports') allReportsInput: unknown,
    @Query('status') statusInput: unknown,
  ): Promise<void> {
    if (!this.authorizeDashboard(req, res)) {
      return;
    }

    const scriptNonce = randomBytes(16).toString('base64');
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${scriptNonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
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
    const status = parseStatus(statusInput);
    const report =
      showAllReports || status !== 'all'
        ? await this.repository.read(start, end, { showAllReports, status })
        : await this.repository.read(start, end);
    res.type('html').send(
      renderDashboard({
        start,
        end,
        today,
        showAllReports,
        status,
        scriptNonce,
        report,
      }),
    );
  }

  @Post('bug-reports/:id/resolved')
  async updateBugReportResolved(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<void> {
    if (!this.authorizeDashboard(req, res)) {
      return;
    }

    if (!UUID_V4_REGEX.test(id)) {
      throw new BadRequestException('유효한 UUID 형식이 아닙니다.');
    }

    const resolved =
      typeof body === 'object' &&
      body !== null &&
      'resolved' in body &&
      typeof (body as { resolved: unknown }).resolved === 'boolean'
        ? (body as { resolved: boolean }).resolved
        : null;

    if (resolved === null) {
      throw new BadRequestException('resolved 값은 boolean이어야 합니다.');
    }

    const updated = await this.repository.setBugReportResolved(id, resolved);
    if (!updated) {
      throw new NotFoundException('오류 제보를 찾을 수 없습니다.');
    }

    res.status(HttpStatus.OK).json({
      id: updated.id,
      resolved: updated.resolvedAt !== null,
      resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
    });
  }
}
