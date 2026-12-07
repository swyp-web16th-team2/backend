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
import { meetingIdParamSchema } from './dto/space-home.request.dto.js';
import {
  EndMeetingResponseDto,
  SpaceHomeResponseDto,
} from './dto/space-home.response.dto.js';
import type {
  MeetingEndResult,
  SpaceHomeResult,
} from './space-home.entity.js';
import { SpaceHomeService } from './space-home.service.js';

@ApiTags('Space')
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
      '현재 모임(가장 최근에 만든 모임)의 상태와 D-Day를 조회합니다. 확정(CONFIRMED) 이후에는 확정 장소도 함께 반환하고, 모임장이 모임 다음 날(KST 0시)부터 보면 canEnd가 true가 됩니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({ description: '홈 상태', type: SpaceHomeResponseDto })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우 (UNAUTHENTICATED)',
  })
  @ApiForbiddenResponse({
    description:
      '현재 세션이 해당 모임 공간에 속하지 않음 (SPACE_ACCESS_DENIED)',
  })
  @ApiNotFoundResponse({
    description: '모임 정보를 찾을 수 없음 (MEETING_NOT_FOUND)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
    summary: '모임 종료',
    description:
      '모임장이 확정(CONFIRMED)된 모임을 모임 다음 날(KST 0시)부터 종료(ENDED)합니다. 이미 종료된 모임에 다시 요청하면 에러 없이 현재 상태를 반환합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiParam({ name: 'meetingId', format: 'uuid', description: '모임 ID' })
  @ApiOkResponse({
    description: '종료된 모임 상태',
    type: EndMeetingResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우 (UNAUTHENTICATED)',
  })
  @ApiForbiddenResponse({
    description:
      '해당 모임 공간에 속하지 않음 (SPACE_ACCESS_DENIED) 또는 모임장이 아님 (HOST_ONLY)',
  })
  @ApiNotFoundResponse({
    description:
      '모임이 없거나 다른 모임 공간의 모임임 (MEETING_NOT_FOUND)',
  })
  @ApiConflictResponse({
    description:
      '장소가 확정되지 않음 (MEETING_NOT_CONFIRMED) 또는 아직 모임 날짜가 지나지 않음 (MEETING_NOT_FINISHED)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
