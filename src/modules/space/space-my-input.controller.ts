import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Put,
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
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { CurrentSession } from '../auth/current-session.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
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
      '현재 로그인된 프로필의 최신 모임 입력 상태(출발 위치, 취향 3개, 희망 장소 제안)와 모임 전체 완료 인원 수를 조회합니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '내 입력 정보 조회 성공',
    type: MyInputResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우',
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
  async getMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    this.assertSpaceMembership(session, roomId);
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
      '출발 위치, 오늘의 취향 3개, 선택적 희망 장소(0~1개)를 단일 트랜잭션으로 저장합니다. 최신 모임이 COLLECTING 상태일 때만 수정할 수 있습니다.',
  })
  @ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
  @ApiOkResponse({
    description: '내 입력 저장 완료',
    type: MyInputResponseDto,
  })
  @ApiBadRequestResponse({
    description: '입력값 검증 실패 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: '세션 쿠키가 없거나 만료·무효인 경우',
  })
  @ApiForbiddenResponse({
    description:
      '현재 세션이 해당 모임 공간에 속하지 않음 (SPACE_ACCESS_DENIED)',
  })
  @ApiNotFoundResponse({
    description: '모임 정보를 찾을 수 없음 (MEETING_NOT_FOUND)',
  })
  @ApiConflictResponse({
    description:
      '투표가 시작되었거나 종료된 모임에서는 입력을 수정할 수 없음 (MEETING_INPUT_CLOSED)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
  async upsertMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: upsertMyInputRequestSchema,
      pipes: [new ZodValidationPipe(upsertMyInputRequestSchema)],
    })
    body: UpsertMyInputRequestBody,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    this.assertSpaceMembership(session, roomId);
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

  private assertSpaceMembership(
    session: AuthenticatedSession,
    roomId: string,
  ): void {
    if (session.profile.spaceId !== roomId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'SPACE_ACCESS_DENIED',
        '해당 모임 공간에 속한 프로필이 아닙니다.',
      );
    }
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
