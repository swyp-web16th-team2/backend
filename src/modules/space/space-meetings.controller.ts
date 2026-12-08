import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiCookieConfigServiceUnavailableResponse,
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiRateLimitErrorResponse,
  ApiSessionUnauthorizedResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { CurrentSession } from '../auth/current-session.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { assertSpaceMembership } from './assert-space-membership.js';
import {
  type CreateSpaceMeetingRequestBody,
  createSpaceMeetingRequestSchema,
} from './dto/create-space-meeting.request.dto.js';
import { CreateSpaceMeetingResponseDto } from './dto/create-space-meeting.response.dto.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import { serializeCreatedSpaceMeeting } from './space.entity.js';
import { SpaceMeetingsService } from './space-meetings.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/meetings')
export class SpaceMeetingsController {
  constructor(private readonly spaceMeetingsService: SpaceMeetingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({
    keyPrefix: 'space-meetings-create',
    limit: 20,
    windowMs: 60_000,
  })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '모임장 전용 기존 모임 공간 내 새 모임(회차) 추가',
    description:
      '모임장(`isHost === true`)이 기존 모임 공간에 새 모임 회차(`status: "COLLECTING"`)를 추가합니다. 기존 참여자 프로필과 세션은 유지되며, 새 모임의 취향·출발지·장소 제안이 새로 시작됩니다. 직전 모임이 확정(`CONFIRMED`) 또는 종료(`ENDED`) 상태일 때만 추가할 수 있으며, `COLLECTING`·`VOTING`·`VOTE_CLOSED` 진행 중이면 `409 MEETING_ALREADY_IN_PROGRESS`를 반환합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiCreatedResponse({
    description: '새 모임 회차 생성 완료 (`status: "COLLECTING"`)',
    type: CreateSpaceMeetingResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'meetingName',
        reason: '모임 이름은 2자 이상 8자 이하로 입력해 주세요.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '타 모임 공간 접근 또는 모임장 권한 아님',
    examples: {
      SPACE_ACCESS_DENIED: {
        summary: '다른 모임 공간 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      HOST_ONLY_ACTION: {
        summary: '일반 모임원 요청 차단',
        value: {
          code: 'HOST_ONLY_ACTION',
          message: '모임장만 새 모임을 추가할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '모임 공간을 찾을 수 없음 (`SPACE_NOT_FOUND`)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '직전 모임이 아직 진행 중이라 새 모임을 만들 수 없음',
    example: {
      code: 'MEETING_ALREADY_IN_PROGRESS',
      message: '진행 중인 모임이 있어 새 모임을 추가할 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async createMeeting(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
    @Body({
      schema: createSpaceMeetingRequestSchema,
      pipes: [new ZodValidationPipe(createSpaceMeetingRequestSchema)],
    })
    body: CreateSpaceMeetingRequestBody,
  ): Promise<CreateSpaceMeetingResponseDto> {
    assertSpaceMembership(session, roomId);
    const created = await this.spaceMeetingsService.createMeeting({
      spaceId: roomId,
      profileId: session.profile.id,
      isHost: session.profile.isHost,
      meetingName: body.meetingName,
      scheduledAt: new Date(body.scheduledAt),
      expectedMembers: body.expectedMembers,
    });

    return {
      spaceId: created.spaceId,
      spaceName: created.spaceName,
      meeting: serializeCreatedSpaceMeeting(created.meeting),
    };
  }
}
