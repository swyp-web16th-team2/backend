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
  ApiCookieConfigServiceUnavailableResponse,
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
      '같은 모임 공간의 UTC 기준 최근 1년(`endedAt`이 있으면 `endedAt`, `null`이면 `scheduledAt` 기준) 이내 종료(`ENDED`)되고 확정 장소 정보가 있는 모임 이력을 `scheduledAt` 내림차순(동률 시 `createdAt` 내림차순)으로 조회합니다. `participantCount`는 입력 레코드를 제출한 인원 수입니다. 해당 모임 공간 멤버의 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description:
      '모임 히스토리 목록 (종료된 모임이 없으면 `{ spaceId, items: [] }` 반환)',
    type: SpaceHistoryResponseDto,
    examples: {
      withHistory: {
        summary: '종료된 모임 이력이 있는 경우',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          items: [
            {
              meetingId: '660e8400-e29b-41d4-a716-446655440000',
              name: '돼지꿀꿀모여라',
              scheduledAt: '2026-11-20T09:00:00.000Z',
              endedAt: '2026-11-21T00:00:00.000Z',
              expectedMembers: 3,
              participantCount: 3,
              confirmedPlace: {
                name: '서울숲',
                address: '서울 성동구 뚝섬로 273',
                latitude: 37.5444,
                longitude: 127.0374,
              },
            },
          ],
        },
      },
      emptyHistory: {
        summary: '종료된 모임 이력이 없는 경우',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          items: [],
        },
      },
    },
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
  @ApiCookieConfigServiceUnavailableResponse()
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
