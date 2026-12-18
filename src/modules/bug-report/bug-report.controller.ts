import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiInternalServerErrorDocResponse,
  ApiRateLimitErrorResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
} from '../../common/swagger/api-error-responses.decorator.js';
import { extractSessionToken } from '../auth/session-cookie.js';
import { BugReportService } from './bug-report.service.js';
import {
  type CreateBugReportRequestBody,
  createBugReportRequestSchema,
} from './dto/create-bug-report.request.dto.js';
import { CreateBugReportResponseDto } from './dto/create-bug-report.response.dto.js';

const MAX_USER_AGENT_LENGTH = 500;
const BUG_REPORT_RATE_LIMIT = 10;

function extractUserAgent(request: Request): string | null {
  const raw = request.headers['user-agent'];
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.slice(0, MAX_USER_AGENT_LENGTH);
}

@ApiTags('BugReport')
@Controller('bug-reports')
export class BugReportController {
  constructor(private readonly bugReportService: BugReportService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RateLimitGuard)
  @RateLimit({
    keyPrefix: 'bug-report-create',
    limit: BUG_REPORT_RATE_LIMIT,
    windowMs: 60_000,
  })
  @ApiOperation({
    summary: '오류 제보 접수',
    description:
      '상단 사이렌 아이콘 바텀시트에서 입력한 오류 제보 내용을 DB에 저장하고, `DISCORD_BUG_REPORT_WEBHOOK_URL`이 설정되어 있으면 Discord 알림을 전송합니다(웹훅 실패 시에도 DB 저장과 `201` 응답은 유지). 로그인(`moit_session` 쿠키) 여부와 무관하게 호출할 수 있으며, 유효한 세션 쿠키가 함께 전송된 경우 제보자 `profileId`를 자동으로 기록합니다. 만료되었거나 무효한 세션 쿠키가 들어와도 401로 막지 않고 익명 제보로 정상 접수합니다.',
  })
  @ApiCreatedResponse({
    description: '오류 제보 접수 완료',
    type: CreateBugReportResponseDto,
    headers: rateLimitSuccessHeaders(BUG_REPORT_RATE_LIMIT),
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'content',
        reason: '오류 제보 내용을 입력해 주세요.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiRateLimitErrorResponse({ limit: BUG_REPORT_RATE_LIMIT })
  @ApiInternalServerErrorDocResponse()
  async create(
    @Req() request: Request,
    @Body({
      schema: createBugReportRequestSchema,
      pipes: [new ZodValidationPipe(createBugReportRequestSchema)],
    })
    body: CreateBugReportRequestBody,
  ): Promise<CreateBugReportResponseDto> {
    const created = await this.bugReportService.create({
      content: body.content,
      pagePath: body.pagePath ?? null,
      roomId: body.roomId ?? null,
      meetingId: body.meetingId ?? null,
      sessionToken: extractSessionToken(request) || null,
      userAgent: extractUserAgent(request),
    });

    return {
      id: created.id,
      createdAt: created.createdAt.toISOString(),
    };
  }
}
