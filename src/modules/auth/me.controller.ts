import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthenticatedSession } from './auth.entity.js';
import { CurrentSession } from './current-session.decorator.js';
import { MeResponseDto } from './dto/me.response.dto.js';
import { SessionAuthGuard } from './session-auth.guard.js';

@ApiTags('Auth')
@Controller('me')
export class MeController {
  @Get()
  @UseGuards(SessionAuthGuard)
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '내 프로필·현재 모임 상태 조회',
    description:
      'swyp_session 쿠키를 검증하고 현재 프로필, 소속 공간, 최신 모임 진행 상태를 반환합니다.',
  })
  @ApiOkResponse({
    description: '현재 세션 사용자 정보',
    type: MeResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우',
  })
  getMe(@CurrentSession() session: AuthenticatedSession): MeResponseDto {
    return {
      profile: {
        id: session.profile.id,
        spaceId: session.profile.spaceId,
        nickname: session.profile.nickname,
        photoUrl: session.profile.photoUrl,
        isHost: session.profile.isHost,
        joinedAt: session.profile.joinedAt.toISOString(),
      },
      space: {
        id: session.space.id,
        name: session.space.name,
      },
      meeting: session.latestMeeting
        ? {
            id: session.latestMeeting.id,
            name: session.latestMeeting.name,
            scheduledAt: session.latestMeeting.scheduledAt.toISOString(),
            expectedMembers: session.latestMeeting.expectedMembers,
            currentMembers: session.latestMeeting.currentMembers,
            status: session.latestMeeting.status,
            myInput: {
              startingPointCompleted:
                session.latestMeeting.myInput.startingPointCompleted,
              tasteCompleted: session.latestMeeting.myInput.tasteCompleted,
              placeProposalCompleted:
                session.latestMeeting.myInput.placeProposalCompleted,
            },
          }
        : null,
    };
  }
}
