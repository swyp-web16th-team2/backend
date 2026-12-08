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
import { SpaceInputsResponseDto } from './dto/space-inputs.response.dto.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';
import { SpaceInputsService } from './space-inputs.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/inputs')
export class SpaceInputsController {
  constructor(private readonly spaceInputsService: SpaceInputsService) {}

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-inputs-read', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '취향 수집 대기 현황 조회',
    description:
      '최신 모임에서 출발지·취향·장소 제안 3단계를 모두 마친 멤버 목록과 진행 현황(`completedMembers`/`expectedMembers`)을 조회합니다. `canStartVoting`은 완료자가 2명 이상임을 나타냅니다. 수동 시작은 모임장 권한·현재 상태·후보 존재 여부도 검사합니다. 부수 효과가 없는 읽기 전용 API입니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '입력 완료 멤버 목록 및 투표 시작 가능 여부',
    type: SpaceInputsResponseDto,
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
  async getInputs(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceInputsResponseDto> {
    assertSpaceMembership(session, roomId);
    const r = await this.spaceInputsService.getInputs(roomId);
    return {
      spaceId: r.spaceId,
      meetingId: r.meetingId,
      meetingStatus: r.meetingStatus,
      expectedMembers: r.expectedMembers,
      currentMembers: r.currentMembers,
      completedMembers: r.completedMembers,
      canStartVoting: r.canStartVoting,
      createdAt: r.createdAt.toISOString(),
      sharedAt: r.sharedAt?.toISOString() ?? null,
      votingAutoStartAt:
        computeVotingAutoStartAt(r.sharedAt)?.toISOString() ?? null,
      members: r.members.map((m) => ({
        profileId: m.profileId,
        nickname: m.nickname,
        photoUrl: m.photoUrl,
        isHost: m.isHost,
        isMe: m.profileId === session.profile.id,
        startingPointName: m.startingPointName,
        completedAt: m.completedAt.toISOString(),
      })),
    };
  }
}
