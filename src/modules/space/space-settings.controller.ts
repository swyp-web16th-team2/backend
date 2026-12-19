import { Body, Controller, Param, Patch, UseGuards } from '@nestjs/common';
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
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import {
  serializeMeetingVotingState,
  type AuthenticatedSession,
} from '../auth/auth.entity.js';
import { CurrentSession } from '../auth/current-session.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { assertSpaceMembership } from './assert-space-membership.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import { SpaceSettingsResponseDto } from './dto/space-settings.response.dto.js';
import {
  type UpdateSpaceSettingsRequestBody,
  updateSpaceSettingsRequestSchema,
} from './dto/update-space-settings.request.dto.js';
import type { SpaceSettingsResult } from './space-settings.entity.js';
import { SpaceSettingsService } from './space-settings.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId')
export class SpaceSettingsController {
  constructor(private readonly spaceSettingsService: SpaceSettingsService) {}

  @Patch()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-settings-patch', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('moit_session')
  @ApiOperation({
    summary: '모임장 전용 모임 공간·모임 설정 수정',
    description:
      '모임장(`isHost === true`)이 모임 공간 이름(`spaceName`), 현재 모임 이름(`meetingName`), 현재 모임 약속 일시(`scheduledAt`)를 부분 수정합니다. 약속 일시를 새 값으로 바꿀 때는 현재 시각 이후만 허용되며(과거 시각 변경 시 `400 VALIDATION_ERROR`), 약속 지역 확정(`CONFIRMED`) 후에도 수정할 수 있습니다. 이미 종료(`ENDED`)된 모임 회차의 `meetingName` · `scheduledAt` 변경만 `409 MEETING_ALREADY_ENDED`로 차단됩니다(`spaceName` 단독 수정은 허용).',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '모임 설정 수정 완료',
    type: SpaceSettingsResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: '_root',
        reason:
          '수정할 모임 설정(공간명, 모임명, 약속 일시)을 하나 이상 입력해 주세요.',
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
          message: '모임장만 모임 설정을 변경할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '모임 공간 또는 모임 정보를 찾을 수 없음',
    examples: {
      SPACE_NOT_FOUND: {
        summary: '모임 공간 없음',
        value: {
          code: 'SPACE_NOT_FOUND',
          message: '존재하지 않는 모임 공간입니다.',
        },
      },
      MEETING_NOT_FOUND: {
        summary: '모임 회차 없음',
        value: {
          code: 'MEETING_NOT_FOUND',
          message: '모임 정보를 찾을 수 없습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '이미 종료된 모임 회차의 모임명·일시 수정 불가',
    example: {
      code: 'MEETING_ALREADY_ENDED',
      message: '이미 종료된 모임의 이름이나 날짜는 수정할 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async updateSpaceSettings(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
    @Body({
      schema: updateSpaceSettingsRequestSchema,
      pipes: [new ZodValidationPipe(updateSpaceSettingsRequestSchema)],
    })
    body: UpdateSpaceSettingsRequestBody,
  ): Promise<SpaceSettingsResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceSettingsService.updateSettings({
      spaceId: roomId,
      profileId: session.profile.id,
      isHost: session.profile.isHost,
      spaceName: body.spaceName,
      meetingName: body.meetingName,
      scheduledAt:
        body.scheduledAt !== undefined ? new Date(body.scheduledAt) : undefined,
    });
    return this.toResponseDto(result);
  }

  private toResponseDto(result: SpaceSettingsResult): SpaceSettingsResponseDto {
    return {
      spaceId: result.spaceId,
      spaceName: result.spaceName,
      meeting: result.meeting
        ? {
            id: result.meeting.id,
            name: result.meeting.name,
            scheduledAt: result.meeting.scheduledAt.toISOString(),
            expectedMembers: result.meeting.expectedMembers,
            currentMembers: result.meeting.currentMembers,
            status: result.meeting.status,
            createdAt: result.meeting.createdAt.toISOString(),
            sharedAt: result.meeting.sharedAt?.toISOString() ?? null,
            votingAutoStartAt:
              result.meeting.votingAutoStartAt?.toISOString() ?? null,
            ...serializeMeetingVotingState(result.meeting),
          }
        : null,
    };
  }
}
