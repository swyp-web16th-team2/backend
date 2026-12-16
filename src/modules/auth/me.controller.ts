import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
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
  SHARE_URL_ROUTING_DESCRIPTION,
  serializeMeetingVotingState,
  type AuthenticatedSession,
} from './auth.entity.js';
import { CurrentSession } from './current-session.decorator.js';
import { MeResponseDto } from './dto/me.response.dto.js';
import {
  type UpdateMeProfileRequestBody,
  updateMeProfileRequestSchema,
} from './dto/update-me.request.dto.js';
import type { UpdatedMyProfile } from './me-profile.entity.js';
import { MeProfileService } from './me-profile.service.js';
import { SessionAuthGuard } from './session-auth.guard.js';

@ApiTags('Auth')
@Controller('me')
export class MeController {
  constructor(private readonly meProfileService: MeProfileService) {}

  @Get()
  @UseGuards(SessionAuthGuard)
  @ApiCookieAuth('moit_session')
  @ApiOperation({
    summary: '내 프로필·현재 모임 상태 조회',
    description:
      '앱 초기 진입 또는 새로고침 시 호출해 로그인 상태와 현재 모임 진행 화면을 복원합니다. `moit_session` HttpOnly 쿠키(`credentials: "include"` / `withCredentials: true`)가 필요하며, 성공 시 슬라이딩 만료(`min(현재 + 7일, 최초 생성 + 30일)`)로 쿠키를 갱신합니다. `meeting`에는 모임 전체 투표 완료 여부(`isVotingCompleted`), 본인 투표 제출 여부(`myVoteCompleted`), 투표·확정 시각이 포함됩니다. ' +
      SHARE_URL_ROUTING_DESCRIPTION +
      ' 공간에 생성된 모임이 없으면 `meeting: null`인 정상 `200`을 반환하며, 세션이 없거나 만료·폐기된 경우 `401 UNAUTHENTICATED`와 함께 무효 쿠키를 즉시 삭제합니다.',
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
    return this.toResponseDto(session);
  }

  @Patch()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'me-profile-patch', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('moit_session')
  @ApiOperation({
    summary: '내 프로필(닉네임·사진) 수정',
    description:
      '현재 로그인된 모임원의 닉네임(`2~8자`, 공간 내 중복 불가)과 프로필 이미지 URL(`null` 전달 시 삭제)을 부분 수정합니다. 생략한 필드는 기존 값을 유지하며, PIN·모임장 권한·다른 참여자 프로필은 수정할 수 없습니다.',
  })
  @ApiOkResponse({
    description: '프로필 수정 완료 (최신 MeResponseDto 반환)',
    type: MeResponseDto,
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
          '수정할 프로필 정보(닉네임 또는 사진)를 하나 이상 입력해 주세요.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 409,
    description: '같은 모임 공간 내 닉네임 중복 (`NICKNAME_TAKEN`)',
    example: {
      code: 'NICKNAME_TAKEN',
      message: '이미 사용 중인 닉네임입니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async updateMe(
    @CurrentSession() session: AuthenticatedSession,
    @Body({
      schema: updateMeProfileRequestSchema,
      pipes: [new ZodValidationPipe(updateMeProfileRequestSchema)],
    })
    body: UpdateMeProfileRequestBody,
  ): Promise<MeResponseDto> {
    const updatedProfile = await this.meProfileService.updateMyProfile({
      profileId: session.profile.id,
      spaceId: session.profile.spaceId,
      nickname: body.nickname,
      photoUrl: body.photoUrl,
    });
    return this.toResponseDto(session, updatedProfile);
  }

  private toResponseDto(
    session: AuthenticatedSession,
    updatedProfile?: UpdatedMyProfile,
  ): MeResponseDto {
    const profile = updatedProfile ?? session.profile;
    return {
      profile: {
        id: profile.id,
        spaceId: profile.spaceId,
        nickname: profile.nickname,
        photoUrl: profile.photoUrl,
        isHost: session.profile.isHost,
        joinedAt: profile.joinedAt.toISOString(),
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
            createdAt: session.latestMeeting.createdAt.toISOString(),
            sharedAt: session.latestMeeting.sharedAt?.toISOString() ?? null,
            votingAutoStartAt:
              session.latestMeeting.votingAutoStartAt?.toISOString() ?? null,
            ...serializeMeetingVotingState(session.latestMeeting),
            myInput: {
              startingPointCompleted:
                session.latestMeeting.myInput.startingPointCompleted,
              tasteCompleted: session.latestMeeting.myInput.tasteCompleted,
              placeProposalCompleted:
                session.latestMeeting.myInput.placeProposalCompleted,
            },
            myVoteCompleted: session.latestMeeting.myVoteCompleted,
          }
        : null,
    };
  }
}
