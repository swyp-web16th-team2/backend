import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiCookieConfigServiceUnavailableResponse,
  ApiInternalServerErrorDocResponse,
  ApiSessionUnauthorizedResponse,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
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
      '앱 초기 진입 또는 새로고침 시 호출해 로그인 상태와 현재 모임 진행 화면을 복원합니다. `swyp_session` HttpOnly 쿠키(`credentials: "include"` / `withCredentials: true`)가 필요하며, 성공 시 슬라이딩 만료(`min(현재 + 7일, 최초 생성 + 30일)`)로 쿠키를 갱신합니다. 공간에 생성된 모임이 없으면 `meeting: null`인 정상 `200`을 반환하며, 세션이 없거나 만료·폐기된 경우 `401 UNAUTHENTICATED`와 함께 무효 쿠키를 즉시 삭제합니다.',
  })
  @ApiOkResponse({
    description: '현재 세션 사용자 정보 및 최신 모임 진행 상태',
    type: MeResponseDto,
    headers: SESSION_SET_COOKIE_HEADER,
  })
  @ApiSessionUnauthorizedResponse()
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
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
