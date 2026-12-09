import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import {
  SHARE_URL_ROUTING_DESCRIPTION,
  serializeMeetingVotingState,
} from '../auth/auth.entity.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiCookieConfigServiceUnavailableResponse,
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiRateLimitErrorResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import {
  extractSessionToken,
  setSessionCookie,
} from '../auth/session-cookie.js';
import {
  type CreateSpaceRequestBody,
  createSpaceRequestSchema,
  roomIdParamSchema,
} from './dto/create-space.request.dto.js';
import {
  type JoinSpaceRequestBody,
  joinSpaceRequestSchema,
  type LoginSessionRequestBody,
  loginSessionRequestSchema,
} from './dto/join-space.request.dto.js';
import {
  CreateSpaceResponseDto,
  LoginSpaceResponseDto,
  SpaceInfoResponseDto,
  SpaceProfilesResponseDto,
} from './dto/space.response.dto.js';
import {
  serializeCreatedSpaceMeeting,
  type CreatedSpaceResult,
  type LoginSpaceResult,
} from './space.entity.js';
import { SpaceService } from './space.service.js';

@ApiTags('Space')
@Controller('spaces')
export class SpaceController {
  constructor(private readonly spaceService: SpaceService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-create', limit: 10, windowMs: 60_000 })
  @ApiOperation({
    summary: '모임 공간 및 초기 모임 생성',
    description:
      '모임장 프로필(닉네임·사진·4자리 PIN)과 모임 정보로 모임 공간과 첫 모임을 생성하고 `swyp_session` HttpOnly 쿠키를 발급합니다. 요청 `scheduledAt`은 타임존 오프셋 포함 ISO 8601(`2026-12-20T18:00:00+09:00`) 필수이며 응답은 UTC(`2026-12-20T09:00:00.000Z`)로 반환됩니다. 브라우저 쿠키 저장·전송에는 `credentials: "include"` / `withCredentials: true`가 필요하며, 기존 쿠키가 있더라도 서버의 이전 세션 토큰을 별도로 폐기하지 않고 새 쿠키로 덮어씁니다.',
  })
  @ApiCreatedResponse({
    description: '모임 공간 생성 및 모임장 세션 쿠키 발급 완료',
    type: CreateSpaceResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(10),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'host.nickname',
        reason: '닉네임은 2자 이상 8자 이하로 입력해 주세요.',
      },
      {
        field: 'expectedMembers',
        reason: '모임 인원은 최소 2명이어야 합니다.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiRateLimitErrorResponse({ limit: 10 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse(true)
  async createSpace(
    @Body({
      schema: createSpaceRequestSchema,
      pipes: [new ZodValidationPipe(createSpaceRequestSchema)],
    })
    body: CreateSpaceRequestBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateSpaceResponseDto> {
    const created = await this.spaceService.createSpace({
      spaceName: body.spaceName,
      scheduledAt: new Date(body.scheduledAt),
      expectedMembers: body.expectedMembers,
      host: {
        nickname: body.host.nickname,
        pin: body.host.pin,
        photoUrl: body.host.photoUrl ?? null,
      },
    });

    return this.respondWithSession(res, created);
  }

  @Get(':roomId')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-info', limit: 60, windowMs: 60_000 })
  @ApiOperation({
    summary: '초대장 및 모임 진행 상태 조회',
    description:
      '인증 없이 호출 가능한 공개 초대장 조회 API입니다. 초대 링크의 `roomId`로 모임 공간 정보, 모임장 닉네임, 현재 인원, 정원 도달 여부(`isFull`, 8명 기준), 진행 상태(`status`), 모임 전체 투표 완료 여부(`isVotingCompleted`)와 투표·확정 시각을 조회합니다. ' +
      SHARE_URL_ROUTING_DESCRIPTION,
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '모임 공간 및 초대장 정보',
    type: SpaceInfoResponseDto,
    example: {
      spaceId: '550e8400-e29b-41d4-a716-446655440000',
      spaceName: '강남번개',
      hostNickname: '윤하',
      meeting: {
        id: '660e8400-e29b-41d4-a716-446655440000',
        name: '강남번개',
        scheduledAt: '2026-12-20T09:00:00.000Z',
        expectedMembers: 4,
        currentMembers: 4,
        isFull: false,
        status: 'COLLECTING',
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      },
    },
    headers: rateLimitSuccessHeaders(60),
  })
  @ApiValidationErrorResponse({
    description: '잘못된 `roomId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: '_root', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiErrorResponse({
    status: 404,
    description:
      '존재하지 않는 모임 공간, 또는 공간·모임장·최신 모임 정보가 누락된 경우 (`SPACE_NOT_FOUND`)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  async getSpaceInfo(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
  ): Promise<SpaceInfoResponseDto> {
    const info = await this.spaceService.getSpaceInfo(roomId);

    return {
      spaceId: info.spaceId,
      spaceName: info.spaceName,
      hostNickname: info.hostNickname,
      meeting: {
        id: info.meeting.id,
        name: info.meeting.name,
        scheduledAt: info.meeting.scheduledAt.toISOString(),
        expectedMembers: info.meeting.expectedMembers,
        currentMembers: info.meeting.currentMembers,
        isFull: info.meeting.isFull,
        status: info.meeting.status,
        createdAt: info.meeting.createdAt.toISOString(),
        sharedAt: info.meeting.sharedAt?.toISOString() ?? null,
        votingAutoStartAt:
          info.meeting.votingAutoStartAt?.toISOString() ?? null,
        ...serializeMeetingVotingState(info.meeting),
      },
    };
  }

  @Get(':roomId/profiles')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-profiles-list', limit: 60, windowMs: 60_000 })
  @ApiOperation({
    summary: '모임 공간 프로필 목록 조회 (재입장 선택용)',
    description:
      '인증 없이 호출 가능한 재입장 프로필 선택용 API입니다. 초대 링크로 재참여할 때 본인 프로필을 선택할 수 있도록 참여 순서(`joinedAt` 오름차순)대로 닉네임과 사진 목록을 반환합니다. (**취향 수집 대기 화면의 "입력한 멤버" 목록 및 출발지명(`startingPointName`) 조회는 인증 전용 `GET /api/spaces/:roomId/inputs`를 사용하세요.**)',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '프로필 목록',
    type: SpaceProfilesResponseDto,
    headers: rateLimitSuccessHeaders(60),
  })
  @ApiValidationErrorResponse({
    description: '잘못된 `roomId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: '_root', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiErrorResponse({
    status: 404,
    description:
      '존재하지 않는 모임 공간 (`SPACE_NOT_FOUND` — 공간 레코드 존재 여부 기준)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  async listProfiles(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
  ): Promise<SpaceProfilesResponseDto> {
    const result = await this.spaceService.listProfiles(roomId);

    return {
      spaceId: result.spaceId,
      profiles: result.profiles.map((profile) => ({
        id: profile.id,
        nickname: profile.nickname,
        photoUrl: profile.photoUrl,
        isHost: profile.isHost,
        joinedAt: profile.joinedAt.toISOString(),
      })),
    };
  }

  @Post(':roomId/profiles')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-join', limit: 20, windowMs: 60_000 })
  @ApiOperation({
    summary: '초대 링크 신규 모임원 참가',
    description:
      '초대 링크로 들어온 신규 모임원의 닉네임·사진·4자리 PIN을 등록하고 새 `swyp_session` 쿠키를 발급합니다(요청에 기존 쿠키가 있으면 이전 세션을 자동 폐기 후 교체). 서버는 `공간·최신 모임 존재 → COLLECTING/VOTING 상태 → 정원 8명 미만 → 닉네임 중복` 순서로 검사하며, 마감과 만석이 겹치면 `MEETING_JOIN_CLOSED`를 먼저 반환합니다. 브라우저 요청 시 `credentials: "include"`가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiCreatedResponse({
    description: '모임원 참가 및 세션 쿠키 발급 완료',
    type: CreateSpaceResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [{ field: 'pin', reason: 'PIN은 숫자 4자리여야 합니다.' }],
    includeMalformedJson: true,
  })
  @ApiErrorResponse({
    status: 404,
    description:
      '존재하지 않는 모임 공간 또는 최신 모임 회차가 없는 경우 (`SPACE_NOT_FOUND`)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description:
      '모임 공간 정원 8명 도달(`SPACE_FULL`), 닉네임 중복(`NICKNAME_TAKEN`), 또는 투표 마감 이후 참가 불가(`MEETING_JOIN_CLOSED`)',
    examples: {
      spaceFull: {
        summary: '모임 공간 정원 8명 도달 (SPACE_FULL, currentMembers >= 8)',
        value: {
          code: 'SPACE_FULL',
          message: '모임 인원이 가득 찼습니다.',
        },
      },
      nicknameTaken: {
        summary: '모임 공간 내 닉네임 중복 (NICKNAME_TAKEN)',
        value: {
          code: 'NICKNAME_TAKEN',
          message: '이미 사용 중인 닉네임입니다.',
        },
      },
      meetingJoinClosed: {
        summary: '투표 마감 이후 신규 참가 불가 (MEETING_JOIN_CLOSED)',
        value: {
          code: 'MEETING_JOIN_CLOSED',
          message: '이미 투표가 마감되어 새로 참여할 수 없습니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse(true)
  async joinSpace(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: joinSpaceRequestSchema,
      pipes: [new ZodValidationPipe(joinSpaceRequestSchema)],
    })
    body: JoinSpaceRequestBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateSpaceResponseDto> {
    const previousSessionToken = extractSessionToken(req) || undefined;
    const joined = await this.spaceService.joinSpace({
      roomId,
      nickname: body.nickname,
      pin: body.pin,
      photoUrl: body.photoUrl ?? null,
      previousSessionToken,
    });

    return this.respondWithSession(res, joined);
  }

  @Post(':roomId/session')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-login', limit: 20, windowMs: 60_000 })
  @ApiOperation({
    summary: '기존 모임원 PIN 재입장 (로그인)',
    description:
      '기존 모임원 프로필(`profileId`)과 4자리 PIN을 검증해 새 `swyp_session` 쿠키를 발급합니다(기존 쿠키가 있으면 이전 세션을 자동 폐기 후 교체). 정원 8명 도달 여부나 모임 진행 상태(`VOTE_CLOSED`·`CONFIRMED`·`ENDED` 포함)와 무관하게 허용됩니다.\n\n' +
      '- **로그인 직후 화면 분기**: 응답 `meeting.myInput`(`startingPointCompleted`, `tasteCompleted`, `placeProposalCompleted`)이 모두 `true`이면 최신 회차의 취향 수집 입력을 마친 상태이므로 추가 조회 없이 곧바로 대기방/투표/모임 홈으로 이동할 수 있습니다(`COLLECTING`+미완료 → 입력 화면, `COLLECTING`+완료 → 대기방, `VOTING` → 투표 화면, `isVotingCompleted=true` → 모임 홈).\n' +
      '- **PIN 시도 제한 동작**: IP 가드(분당 20회)와 Zod 검증을 통과한 뒤, 공간·프로필 조회 및 PIN 비교 **전에** `roomId + profileId` 기준 카운터를 먼저 차감합니다. 첫 시도에 60초 창이 열리고 1~5회 실패는 `401 INVALID_PIN`을 반환하며, 창 내 5회차 시도가 들어오면 그 시각부터 60초 잠금이 재고정되어 **6회차 시도부터는 올바른 PIN을 입력해도 `429 PIN_ATTEMPTS_EXCEEDED`** 를 반환합니다. 잠금 중 추가 시도는 만료를 연장하지 않고, 만료 후 다음 요청부터 새 카운터를 시작하며, 올바른 PIN으로 로그인에 성공하면 카운터가 초기화됩니다. 존재하지 않는 공간·프로필 요청도 먼저 횟수를 소비한 뒤 `404`/`401`이 반환될 수 있습니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description:
      '재입장·세션 쿠키 발급 완료 (최신 회차의 내 입력 완료 여부 포함)',
    type: LoginSpaceResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      { field: 'profileId', reason: '올바른 프로필 ID(UUID)가 아닙니다.' },
    ],
    includeMalformedJson: true,
  })
  @ApiErrorResponse({
    status: 401,
    description:
      'PIN 불일치 또는 해당 공간에 존재하지 않는 프로필 (`INVALID_PIN`, 보안상 프로필 존재 여부는 구분해 노출하지 않으며 쿠키는 삭제하지 않음)',
    example: {
      code: 'INVALID_PIN',
      message: '프로필 또는 PIN이 올바르지 않습니다.',
    },
  })
  @ApiErrorResponse({
    status: 404,
    description:
      '존재하지 않는 모임 공간 또는 최신 모임 회차가 없는 경우 (`SPACE_NOT_FOUND`)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiRateLimitErrorResponse({
    limit: 20,
    description:
      '60초 창 내 5회 소진 후 6회차부터 60초 잠금(`PIN_ATTEMPTS_EXCEEDED`) 또는 IP 요청 횟수 제한 초과(`TOO_MANY_REQUESTS`)',
    extraExamples: {
      pinAttemptsExceeded: {
        summary: '5회 소진 후 6회차부터 60초 잠금 (PIN_ATTEMPTS_EXCEEDED)',
        value: {
          code: 'PIN_ATTEMPTS_EXCEEDED',
          message:
            'PIN 입력 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.',
        },
      },
    },
  })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse(true)
  async loginToSpace(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: loginSessionRequestSchema,
      pipes: [new ZodValidationPipe(loginSessionRequestSchema)],
    })
    body: LoginSessionRequestBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginSpaceResponseDto> {
    const previousSessionToken = extractSessionToken(req) || undefined;
    const loggedIn = await this.spaceService.loginToSpace({
      roomId,
      profileId: body.profileId,
      pin: body.pin,
      previousSessionToken,
    });

    return this.respondWithLoginSession(res, loggedIn);
  }

  private respondWithSession(
    res: Response,
    result: CreatedSpaceResult,
  ): CreateSpaceResponseDto {
    setSessionCookie(res, result.session.rawToken, {
      expiresAt: result.session.expiresAt,
    });

    return {
      spaceId: result.spaceId,
      spaceName: result.spaceName,
      meeting: serializeCreatedSpaceMeeting(result.meeting),
      profile: {
        id: result.profile.id,
        nickname: result.profile.nickname,
        photoUrl: result.profile.photoUrl,
        isHost: result.profile.isHost,
      },
    };
  }

  private respondWithLoginSession(
    res: Response,
    result: LoginSpaceResult,
  ): LoginSpaceResponseDto {
    setSessionCookie(res, result.session.rawToken, {
      expiresAt: result.session.expiresAt,
    });

    return {
      spaceId: result.spaceId,
      spaceName: result.spaceName,
      meeting: {
        ...serializeCreatedSpaceMeeting(result.meeting),
        myInput: result.meeting.myInput,
      },
      profile: {
        id: result.profile.id,
        nickname: result.profile.nickname,
        photoUrl: result.profile.photoUrl,
        isHost: result.profile.isHost,
      },
    };
  }
}
