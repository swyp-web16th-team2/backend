import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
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
import {
  type UpsertMyInputRequestBody,
  upsertMyInputRequestSchema,
} from './dto/my-input.request.dto.js';
import { MyInputResponseDto } from './dto/my-input.response.dto.js';
import type { MyInputResult } from './space-my-input.entity.js';
import { SpaceMyInputService } from './space-my-input.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/my-input')
export class SpaceMyInputController {
  constructor(private readonly spaceMyInputService: SpaceMyInputService) {}

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-my-input-get', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '내 출발 위치·오늘의 취향·희망 장소 제안 조회',
    description:
      '현재 로그인된 프로필의 최신 모임 입력 상태(출발 위치, 취향 3개, 희망 장소 제안)와 모임 전체 완료 인원 수(`progress`)를 조회합니다. 해당 모임 공간에 속한 유효한 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '내 입력 정보 조회 성공',
    type: MyInputResponseDto,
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
  async getMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceMyInputService.getMyInput(
      roomId,
      session.profile.id,
    );
    return this.toResponseDto(result);
  }

  @Put()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-my-input-put', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '내 출발 위치·오늘의 취향·희망 장소 제안 저장/수정',
    description:
      '출발 위치, 오늘의 취향 3개, 선택적 희망 장소(0~1개)를 단일 트랜잭션으로 저장하거나 덮어씁니다. `proposedPlace`를 `null` 또는 생략하면 건너뛰기(`placeProposalSkipped: true`)로 기록되며, 최신 모임이 `COLLECTING` 상태일 때만 수정할 수 있습니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '내 입력 저장 완료',
    type: MyInputResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'tastes',
        reason: '오늘의 취향은 정확히 3개를 선택해 주세요.',
      },
      {
        field: 'startingPoint.latitude',
        reason: '위도는 -90 이상 90 이하여야 합니다.',
      },
    ],
    includeMalformedJson: true,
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
  @ApiErrorResponse({
    status: 409,
    description:
      '투표가 시작되었거나 종료된 모임(`COLLECTING` 이외 상태)에서는 입력을 수정할 수 없음 (`MEETING_INPUT_CLOSED`)',
    example: {
      code: 'MEETING_INPUT_CLOSED',
      message:
        '투표가 시작되었거나 종료된 모임에서는 입력을 수정할 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  async upsertMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: upsertMyInputRequestSchema,
      pipes: [new ZodValidationPipe(upsertMyInputRequestSchema)],
    })
    body: UpsertMyInputRequestBody,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceMyInputService.upsertMyInput({
      spaceId: roomId,
      profileId: session.profile.id,
      startingPoint: {
        name: body.startingPoint.name,
        address: body.startingPoint.address,
        latitude: body.startingPoint.latitude,
        longitude: body.startingPoint.longitude,
      },
      tastes: [...body.tastes],
      proposedPlace: body.proposedPlace
        ? {
            name: body.proposedPlace.name,
            address: body.proposedPlace.address,
            category: body.proposedPlace.category ?? null,
            subwayLine: body.proposedPlace.subwayLine ?? null,
            latitude: body.proposedPlace.latitude,
            longitude: body.proposedPlace.longitude,
            externalPlaceId: body.proposedPlace.externalPlaceId ?? null,
          }
        : null,
    });
    return this.toResponseDto(result);
  }

  private toResponseDto(result: MyInputResult): MyInputResponseDto {
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      meetingStatus: result.meetingStatus,
      completed: result.completed,
      startingPoint: result.startingPoint
        ? {
            name: result.startingPoint.name,
            address: result.startingPoint.address,
            latitude: result.startingPoint.latitude,
            longitude: result.startingPoint.longitude,
            completedAt: result.startingPoint.completedAt.toISOString(),
          }
        : null,
      tastes: [...result.tastes],
      tasteCompletedAt: result.tasteCompletedAt
        ? result.tasteCompletedAt.toISOString()
        : null,
      proposedPlace: result.proposedPlace
        ? {
            candidateId: result.proposedPlace.candidateId,
            name: result.proposedPlace.name,
            category: result.proposedPlace.category,
            address: result.proposedPlace.address,
            subwayLine: result.proposedPlace.subwayLine,
            latitude: result.proposedPlace.latitude,
            longitude: result.proposedPlace.longitude,
            externalPlaceId: result.proposedPlace.externalPlaceId,
          }
        : null,
      placeProposalSkipped: result.placeProposalSkipped,
      placeProposalCompletedAt: result.placeProposalCompletedAt
        ? result.placeProposalCompletedAt.toISOString()
        : null,
      progress: {
        expectedMembers: result.progress.expectedMembers,
        completedMembers: result.progress.completedMembers,
      },
    };
  }
}
