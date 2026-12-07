import {
  Controller,
  Get,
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
  ApiCookieConfigServiceUnavailableResponse,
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

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-share-read', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '초대 링크 공유 상태 조회',
    description:
      '부수 효과 없이 최신 모임의 `sharedAt` 및 `votingAutoStartAt`만 조회합니다. 소켓 재연결 시 누락된 `kakao:share:success` 이벤트 복구 또는 초기 화면 상태 확인 용도로 사용하세요.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description:
      '초대 공유 상태 반환 (모임 상태·공유 여부와 무관하게 읽기 전용)',
    type: SpaceShareResponseDto,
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
  @ApiErrorResponse({
    status: 404,
    description: '모임 정보를 찾을 수 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async getShareStatus(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceShareResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceShareService.getShare(roomId);
    return this.toResponseDto(result);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-share', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '초대 링크 공유 완료 기록',
    description:
      '초대 링크 복사/공유가 실제로 완료되었을 때만 호출하세요(요청 본문 없음). `COLLECTING` 상태에서 모임장이 처음 공유할 때만 `sharedAt`을 1회 기록하고 계산된 `votingAutoStartAt`(`sharedAt + 48시간`)을 반환합니다. 모임원 호출이나 이미 `sharedAt`이 기록된 뒤 재호출 시에는 기존 값을 유지하며, `VOTING` 상태에서 기존 기록이 없었다면 모임장 호출도 `null`을 반환하고, `VOTE_CLOSED`·`CONFIRMED`·`ENDED` 상태에서는 `409 MEETING_SHARE_CLOSED`를 반환합니다. **주의: 모임장이 미공유 상태일 수 있으므로 소켓 재연결 시 자동으로 호출하지 마세요.**',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '초대 공유 상태 반환 (역할·모임 상태별 4가지 응답)',
    type: SpaceShareResponseDto,
    examples: {
      memberBeforeHostShare: {
        summary: '모임장 공유 전에 일반 모임원이 호출한 경우',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          sharedAt: null,
          votingAutoStartAt: null,
        },
      },
      hostFirstShareInCollecting: {
        summary: 'COLLECTING 상태에서 모임장이 최초로 공유 기록한 경우',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          sharedAt: '2026-12-07T06:00:00.000Z',
          votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        },
      },
      alreadyShared: {
        summary:
          '이미 기록된 뒤 재호출하거나 모임원이 후속 호출한 경우 (기존 시각 유지)',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          sharedAt: '2026-12-07T06:00:00.000Z',
          votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        },
      },
      votingWithoutPriorShare: {
        summary:
          'VOTING 상태에서 이전 공유 기록이 없는 경우 (모임장도 null 반환)',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          sharedAt: null,
          votingAutoStartAt: null,
        },
      },
    },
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
  @ApiCookieConfigServiceUnavailableResponse()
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
