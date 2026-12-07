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
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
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
  SpaceInfoResponseDto,
  SpaceProfilesResponseDto,
} from './dto/space.response.dto.js';
import type { CreatedSpaceResult } from './space.entity.js';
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
      '모임장 프로필(닉네임·사진·4자리 PIN)과 모임 정보로 모임 공간과 첫 모임을 생성하고 swyp_session 쿠키를 발급합니다.',
  })
  @ApiCreatedResponse({
    description: '모임 공간 생성 완료',
    type: CreateSpaceResponseDto,
  })
  @ApiBadRequestResponse({
    description: '입력값 검증 실패 (VALIDATION_ERROR)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
      '초대 링크의 roomId로 모임 공간 정보, 모임장 닉네임, 현재 인원 및 진행 상태(status)를 조회합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '모임 공간 정보',
    type: SpaceInfoResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiNotFoundResponse({
    description: '존재하지 않는 모임 공간 (SPACE_NOT_FOUND)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
      },
    };
  }

  @Get(':roomId/profiles')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-profiles-list', limit: 60, windowMs: 60_000 })
  @ApiOperation({
    summary: '모임 공간 프로필 목록 조회 (재입장 선택용)',
    description:
      '초대 링크로 재참여할 때 본인 프로필을 선택할 수 있도록 닉네임과 사진 목록을 반환합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '프로필 목록',
    type: SpaceProfilesResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiNotFoundResponse({
    description: '존재하지 않는 모임 공간 (SPACE_NOT_FOUND)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
      '초대 링크로 들어온 신규 모임원의 닉네임·사진·4자리 PIN을 등록하고 swyp_session 쿠키를 발급합니다. COLLECTING·VOTING 상태 및 8명 미만에서만 참가할 수 있습니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiCreatedResponse({
    description: '모임원 참가 및 세션 발급 완료',
    type: CreateSpaceResponseDto,
  })
  @ApiBadRequestResponse({
    description: '입력값 검증 실패 (VALIDATION_ERROR)',
  })
  @ApiNotFoundResponse({
    description: '존재하지 않는 모임 공간 (SPACE_NOT_FOUND)',
  })
  @ApiConflictResponse({
    description:
      '정원 초과(SPACE_FULL), 닉네임 중복(NICKNAME_TAKEN), 또는 투표 마감 이후 참가 불가(MEETING_JOIN_CLOSED)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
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
      '기존 모임원 프로필과 4자리 PIN을 검증해 새 swyp_session 쿠키를 발급합니다. 정원 8명이나 모임 진행 상태와 무관하게 허용되며 5회 연속 실패 시 60초간 잠급니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '재입장 및 세션 발급 완료',
    type: CreateSpaceResponseDto,
  })
  @ApiBadRequestResponse({
    description: '입력값 검증 실패 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: 'PIN 불일치 또는 존재하지 않는 프로필 (INVALID_PIN)',
  })
  @ApiNotFoundResponse({
    description: '존재하지 않는 모임 공간 (SPACE_NOT_FOUND)',
  })
  @ApiTooManyRequestsResponse({
    description:
      'PIN 시도 횟수 초과(PIN_ATTEMPTS_EXCEEDED) 또는 요청 횟수 제한 초과(TOO_MANY_REQUESTS)',
  })
  async loginToSpace(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: loginSessionRequestSchema,
      pipes: [new ZodValidationPipe(loginSessionRequestSchema)],
    })
    body: LoginSessionRequestBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateSpaceResponseDto> {
    const previousSessionToken = extractSessionToken(req) || undefined;
    const loggedIn = await this.spaceService.loginToSpace({
      roomId,
      profileId: body.profileId,
      pin: body.pin,
      previousSessionToken,
    });

    return this.respondWithSession(res, loggedIn);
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
      meeting: {
        id: result.meeting.id,
        name: result.meeting.name,
        scheduledAt: result.meeting.scheduledAt.toISOString(),
        expectedMembers: result.meeting.expectedMembers,
        currentMembers: result.meeting.currentMembers,
        status: result.meeting.status,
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
