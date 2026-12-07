import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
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
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
} from '../../common/swagger/api-error-responses.decorator.js';
import {
  type RandomNicknameQuery,
  randomNicknameQuerySchema,
} from './dto/random-nickname.request.dto.js';
import { RandomNicknameResponseDto } from './dto/random-nickname.response.dto.js';
import { SpaceNicknameService } from './space-nickname.service.js';

@ApiTags('Space')
@Controller('nicknames')
export class SpaceNicknameController {
  constructor(private readonly spaceNicknameService: SpaceNicknameService) {}

  @Get('random')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    keyPrefix: 'space-nickname-random',
    limit: 60,
    windowMs: 60_000,
  })
  @ApiOperation({
    summary: '랜덤 닉네임 추천(발급)',
    description:
      '모임 공간 개설 또는 초대 입장 시 기본 닉네임으로 사용할 2~8자 랜덤 닉네임을 반환합니다. `roomId` 쿼리 파라미터를 전달하면 조회 시점 기준 해당 모임 공간의 기존 참여자 닉네임을 제외한 값을 반환하며, 생략하면 전체 풀에서 랜덤 닉네임을 반환합니다. 닉네임을 사전에 예약하지는 않으므로 실제 생성·참가 요청 시 동시성으로 중복되면 `409 NICKNAME_TAKEN`이 발생할 수 있습니다.',
  })
  @ApiQuery({
    name: 'roomId',
    required: false,
    type: String,
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description:
      '모임 공간 ID (UUID, 선택 — 초대 참여 시 기존 모임원 닉네임 중복 제외용)',
  })
  @ApiOkResponse({
    description: '랜덤 닉네임 발급 성공',
    type: RandomNicknameResponseDto,
    example: {
      nickname: '신나는수달',
    },
    headers: rateLimitSuccessHeaders(60),
  })
  @ApiValidationErrorResponse({
    description: '잘못된 `roomId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: 'roomId', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiErrorResponse({
    status: 404,
    description: '존재하지 않는 모임 공간 (`SPACE_NOT_FOUND`)',
    example: {
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  async getRandomNickname(
    @Query(new ZodValidationPipe(randomNicknameQuerySchema))
    query: RandomNicknameQuery,
  ): Promise<RandomNicknameResponseDto> {
    const result = await this.spaceNicknameService.generateNickname(
      query.roomId,
    );
    return {
      nickname: result.nickname,
    };
  }
}
