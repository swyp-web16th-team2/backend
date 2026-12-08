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
  ApiExtraModels,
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
import { meetingIdParamSchema } from './dto/space-home.request.dto.js';
import {
  EndMeetingResponseDto,
  HomeConfirmedPlaceDto,
  SpaceHomeResponseDto,
} from './dto/space-home.response.dto.js';
import type { MeetingEndResult, SpaceHomeResult } from './space-home.entity.js';
import { SpaceHomeService } from './space-home.service.js';

@ApiTags('Space')
@ApiExtraModels(HomeConfirmedPlaceDto)
@Controller('spaces/:roomId')
export class SpaceHomeController {
  constructor(private readonly spaceHomeService: SpaceHomeService) {}

  @Get('home')
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-home-get', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '모임 공간 홈 상태 조회',
    description:
      '현재 모임(가장 최근에 만든 회차)의 상태와 D-Day를 조회합니다. `dDay`는 KST 날짜 기준이며 0이면 약속 당일, 양수면 남은 일수, 음수면 약속 날짜가 지난 상태입니다. 확정(`CONFIRMED`)·종료(`ENDED`) 상태에서만 `confirmedPlace`가 채워지고, 모임장이 약속 다음 날(KST 0시)부터 조회하면 `canEnd`가 `true`가 됩니다. 해당 모임 공간 멤버의 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '홈 상태',
    type: SpaceHomeResponseDto,
    examples: {
      beforeConfirm: {
        summary: '장소 확정 전 (투표 중)',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          spaceName: '돼지꿀꿀모여라',
          memberCount: 3,
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingName: '돼지꿀꿀모여라',
          status: 'VOTING',
          scheduledAt: '2027-01-02T01:00:00.000Z',
          dDay: 5,
          isHost: true,
          confirmedPlace: null,
          canEnd: false,
          endedAt: null,
        },
      },
      confirmedBeforeDay: {
        summary: '장소 확정 후 약속 전',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          spaceName: '돼지꿀꿀모여라',
          memberCount: 3,
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingName: '돼지꿀꿀모여라',
          status: 'CONFIRMED',
          scheduledAt: '2027-01-02T01:00:00.000Z',
          dDay: 2,
          isHost: true,
          confirmedPlace: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
          canEnd: false,
          endedAt: null,
        },
      },
      hostCanEnd: {
        summary: '약속 다음 날 모임장 조회 (종료 버튼 노출)',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          spaceName: '돼지꿀꿀모여라',
          memberCount: 3,
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingName: '돼지꿀꿀모여라',
          status: 'CONFIRMED',
          scheduledAt: '2027-01-02T01:00:00.000Z',
          dDay: -1,
          isHost: true,
          confirmedPlace: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
          canEnd: true,
          endedAt: null,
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
  @ApiErrorResponse({
    status: 404,
    description: '모임 공간에 회차가 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async getHome(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceHomeResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceHomeService.getHome(
      roomId,
      session.profile.isHost,
    );
    return this.toHomeResponseDto(result);
  }

  @Post('meetings/:meetingId/end')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'meeting-end', limit: 10, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '모임장이 약속 종료',
    description:
      '모임장이 확정(`CONFIRMED`)된 회차를 약속 다음 날(KST 0시)부터 종료(`ENDED`)합니다. 요청 본문은 없습니다. 상태가 `CONFIRMED`일 때만 바꾸는 조건부 업데이트라 동시에 여러 번 요청해도 한 번만 반영되고, 이미 종료된 회차에 다시 요청하면 에러 없이 기존 종료 시각을 반환합니다. 해당 모임 공간 멤버의 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiParam({
    name: 'meetingId',
    format: 'uuid',
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: '종료할 모임 회차 ID (UUID)',
  })
  @ApiOkResponse({
    description: '종료된 회차 상태 (이미 종료된 회차면 기존 `endedAt` 반환)',
    type: EndMeetingResponseDto,
    example: {
      meetingId: '660e8400-e29b-41d4-a716-446655440000',
      status: 'ENDED',
      endedAt: '2027-01-03T00:10:00.000Z',
    },
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(10),
    },
  })
  @ApiValidationErrorResponse({
    description:
      '잘못된 `roomId` 또는 `meetingId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: '_root', reason: '올바른 모임 회차 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '다른 공간의 세션 또는 모임장이 아닌 모임원',
    examples: {
      spaceAccessDenied: {
        summary: '다른 모임 공간의 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      hostOnly: {
        summary: '모임장 권한 필요',
        value: {
          code: 'HOST_ONLY_ACTION',
          message: '모임장만 모임을 종료할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '회차가 없거나 다른 모임 공간의 회차 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '종료 조건을 충족하지 않음',
    examples: {
      notConfirmed: {
        summary: '장소 확정 전 회차',
        value: {
          code: 'MEETING_NOT_CONFIRMED',
          message: '장소가 확정된 모임만 종료할 수 있습니다.',
        },
      },
      notFinished: {
        summary: '아직 약속 당일이거나 그 전',
        value: {
          code: 'MEETING_NOT_FINISHED',
          message: '모임 날짜가 지난 뒤(다음 날 0시부터) 종료할 수 있습니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 10 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async endMeeting(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Param('meetingId', new ZodValidationPipe(meetingIdParamSchema))
    meetingId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<EndMeetingResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceHomeService.endMeeting({
      spaceId: roomId,
      meetingId,
      isHost: session.profile.isHost,
    });
    return this.toEndResponseDto(result);
  }

  private toHomeResponseDto(result: SpaceHomeResult): SpaceHomeResponseDto {
    return {
      spaceId: result.spaceId,
      spaceName: result.spaceName,
      memberCount: result.memberCount,
      meetingId: result.meetingId,
      meetingName: result.meetingName,
      status: result.status,
      scheduledAt: result.scheduledAt.toISOString(),
      dDay: result.dDay,
      isHost: result.isHost,
      confirmedPlace: result.confirmedPlace
        ? {
            name: result.confirmedPlace.name,
            address: result.confirmedPlace.address,
            latitude: result.confirmedPlace.latitude,
            longitude: result.confirmedPlace.longitude,
          }
        : null,
      canEnd: result.canEnd,
      endedAt: result.endedAt ? result.endedAt.toISOString() : null,
    };
  }

  private toEndResponseDto(result: MeetingEndResult): EndMeetingResponseDto {
    return {
      meetingId: result.meetingId,
      status: result.status,
      endedAt: result.endedAt ? result.endedAt.toISOString() : null,
    };
  }
}
