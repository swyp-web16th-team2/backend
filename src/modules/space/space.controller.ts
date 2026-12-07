import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { setSessionCookie } from '../auth/session-cookie.js';
import {
  type CreateSpaceRequestBody,
  createSpaceRequestSchema,
  roomIdParamSchema,
} from './dto/create-space.request.dto.js';
import {
  CreateSpaceResponseDto,
  SpaceInfoResponseDto,
} from './dto/space.response.dto.js';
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

    setSessionCookie(res, created.session.rawToken, {
      expiresAt: created.session.expiresAt,
    });

    return {
      spaceId: created.spaceId,
      spaceName: created.spaceName,
      meeting: {
        id: created.meeting.id,
        name: created.meeting.name,
        scheduledAt: created.meeting.scheduledAt.toISOString(),
        expectedMembers: created.meeting.expectedMembers,
        currentMembers: created.meeting.currentMembers,
        status: created.meeting.status,
      },
      profile: {
        id: created.profile.id,
        nickname: created.profile.nickname,
        photoUrl: created.profile.photoUrl,
        isHost: created.profile.isHost,
      },
    };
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
}
