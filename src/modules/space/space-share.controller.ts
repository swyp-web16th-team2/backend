import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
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
  ApiErrorResponse,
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
import { SpaceShareResponseDto } from './dto/share-space.response.dto.js';
import type { SpaceShareResult } from './space-share.entity.js';
import { SpaceShareService } from './space-share.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/share')
export class SpaceShareController {
  constructor(private readonly spaceShareService: SpaceShareService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-share', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '초대 링크 공유 완료 기록',
    description:
      '초대 링크 복사/공유 완료 시 또는 Socket.IO 재연결 후 공유 상태 동기화 시 호출합니다. `COLLECTING` 상태에서 모임장이 처음 호출할 때만 `sharedAt`을 1회 기록하고 48시간 뒤 자동 투표 전환 시각(`votingAutoStartAt`)을 반환하며, 모임원이 호출하거나 이미 기록된 뒤 재호출하면 기존 상태를 그대로 반환합니다(요청 본문 없음).',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '초대 공유 상태 반환',
    type: SpaceShareResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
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
  @ApiErrorResponse({
    status: 404,
    description: '모임 정보를 찾을 수 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description:
      '이미 투표가 마감된 모임(`VOTE_CLOSED` 이후)은 초대 링크를 공유할 수 없음 (`MEETING_SHARE_CLOSED`)',
    example: {
      code: 'MEETING_SHARE_CLOSED',
      message: '이미 투표가 마감된 모임은 초대 링크를 공유할 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  async shareSpace(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceShareResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceShareService.recordShare({
      spaceId: roomId,
      isHost: session.profile.isHost,
    });
    return this.toResponseDto(result);
  }

  private toResponseDto(result: SpaceShareResult): SpaceShareResponseDto {
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      sharedAt: result.sharedAt ? result.sharedAt.toISOString() : null,
      votingAutoStartAt: result.votingAutoStartAt
        ? result.votingAutoStartAt.toISOString()
        : null,
    };
  }
}
