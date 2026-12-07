import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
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
      '같은 모임 공간의 최근 1년 이내 종료(ENDED)된 모임 이력(모임명·일시·확정 장소·참여 인원)을 최신순으로 조회합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '모임 히스토리 목록 (종료된 모임이 없으면 빈 배열)',
    type: SpaceHistoryResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우',
  })
  @ApiForbiddenResponse({
    description:
      '현재 세션이 해당 모임 공간에 속하지 않음 (SPACE_ACCESS_DENIED)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
