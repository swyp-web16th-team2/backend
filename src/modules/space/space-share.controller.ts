import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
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
      '초대 링크 공유 완료 시 호출합니다. COLLECTING 상태에서 모임장이 처음 공유할 때만 sharedAt을 1회 기록하고 48시간 뒤 자동 투표 시작 기준 시각(votingAutoStartAt)을 반환합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '초대 공유 상태 반환',
    type: SpaceShareResponseDto,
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
  @ApiNotFoundResponse({
    description: '모임 정보를 찾을 수 없음 (MEETING_NOT_FOUND)',
  })
  @ApiConflictResponse({
    description:
      '이미 투표가 마감된 모임은 초대 링크를 공유할 수 없음 (MEETING_SHARE_CLOSED)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
