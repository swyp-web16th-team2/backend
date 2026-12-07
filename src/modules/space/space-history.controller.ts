import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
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
  ApiInternalServerErrorDocResponse,
  ApiRateLimitErrorResponse,
  ApiSessionUnauthorizedResponse,
  ApiSpaceForbiddenResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { CurrentSession } from '../auth/current-session.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { assertSpaceMembership } from './assert-space-membership.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import { SpaceHistoryResponseDto } from './dto/history.response.dto.js';
import type { SpaceHistoryResult } from './space-history.entity.js';
import { SpaceHistoryService } from './space-history.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/history')
export class SpaceHistoryController {
  constructor(private readonly spaceHistoryService: SpaceHistoryService) {}

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-history-get', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '모임 공간 지난 모임 히스토리 조회',
    description:
      '같은 모임 공간의 최근 1년 이내 종료(`ENDED`)되고 확정 장소 정보가 있는 모임 이력(모임명·일시·확정 장소·참여 인원)을 최신순으로 조회합니다. 해당 모임 공간 멤버의 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '모임 히스토리 목록 (종료된 모임이 없으면 빈 배열 `[]`)',
    type: SpaceHistoryResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(60),
    },
  })
  @ApiValidationErrorResponse({
    description: '잘못된 `roomId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: '_root', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiSpaceForbiddenResponse()
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  async getHistory(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceHistoryResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceHistoryService.getHistory(roomId);
    return this.toResponseDto(result);
  }

  private toResponseDto(result: SpaceHistoryResult): SpaceHistoryResponseDto {
    return {
      spaceId: result.spaceId,
      items: result.items.map((item) => ({
        meetingId: item.meetingId,
        name: item.name,
        scheduledAt: item.scheduledAt.toISOString(),
        endedAt: item.endedAt ? item.endedAt.toISOString() : null,
        expectedMembers: item.expectedMembers,
        participantCount: item.participantCount,
        confirmedPlace: {
          name: item.confirmedPlace.name,
          address: item.confirmedPlace.address,
          latitude: item.confirmedPlace.latitude,
          longitude: item.confirmedPlace.longitude,
        },
      })),
    };
  }
}
