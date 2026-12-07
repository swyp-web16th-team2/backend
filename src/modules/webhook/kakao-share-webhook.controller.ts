import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  type KakaoShareWebhookRequestBody,
  kakaoShareWebhookRequestSchema,
} from './dto/kakao-share-webhook.request.dto.js';
import { KakaoShareWebhookResponseDto } from './dto/kakao-share-webhook.response.dto.js';
import type { HandleKakaoShareWebhookResult } from './kakao-share-webhook.entity.js';
import { KakaoShareWebhookService } from './kakao-share-webhook.service.js';
import { KakaoWebhookAuthGuard } from './kakao-webhook-auth.guard.js';

@ApiTags('Webhook')
@Controller('webhooks/kakao-share')
export class KakaoShareWebhookController {
  constructor(
    private readonly kakaoShareWebhookService: KakaoShareWebhookService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(KakaoWebhookAuthGuard)
  @ApiOperation({
    summary: '카카오톡 공유 웹훅 수신',
    description:
      '카카오 서버로부터 카카오톡 공유 완료 콜백(POST JSON / URL-encoded)을 수신해 Authorization(KakaoAK) 검증 후 Meeting.sharedAt을 1회 기록하고 Socket.IO(kakao:share:success)를 전파합니다.',
  })
  @ApiHeader({
    name: 'Authorization',
    required: true,
    description: 'KakaoAK <KAKAO_ADMIN_KEY>',
  })
  @ApiHeader({
    name: 'X-Kakao-Resource-ID',
    required: false,
    description: '카카오 웹훅 고유 리소스 ID (재전송 중복 방지용)',
  })
  @ApiOkResponse({
    description: '웹훅 처리 완료 (중복 재전송 포함)',
    type: KakaoShareWebhookResponseDto,
  })
  @ApiBadRequestResponse({
    description: '잘못된 요청 본문 또는 UUID 형식 (VALIDATION_ERROR)',
  })
  @ApiUnauthorizedResponse({
    description: 'KakaoAK 인증 실패 (KAKAO_WEBHOOK_UNAUTHORIZED)',
  })
  @ApiNotFoundResponse({
    description: '모임 정보를 찾을 수 없음 (MEETING_NOT_FOUND)',
  })
  @ApiConflictResponse({
    description: '이미 투표가 마감된 모임 (MEETING_SHARE_CLOSED)',
  })
  @ApiServiceUnavailableResponse({
    description: '웹훅 어드민 키 미설정 (HTTP 503, INTERNAL_SERVER_ERROR)',
  })
  async handleKakaoShareWebhook(
    @Body({
      schema: kakaoShareWebhookRequestSchema,
      pipes: [new ZodValidationPipe(kakaoShareWebhookRequestSchema)],
    })
    body: KakaoShareWebhookRequestBody,
    @Headers('x-kakao-resource-id') resourceId?: string,
  ): Promise<KakaoShareWebhookResponseDto> {
    const result = await this.kakaoShareWebhookService.handleShareWebhook({
      spaceId: body.shareRequestId,
      chatType: body.CHAT_TYPE,
      hashChatId: body.HASH_CHAT_ID,
      resourceId,
    });

    return this.toResponseDto(result);
  }

  private toResponseDto(
    result: HandleKakaoShareWebhookResult,
  ): KakaoShareWebhookResponseDto {
    return {
      duplicate: result.duplicate,
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      sharedAt: result.sharedAt ? result.sharedAt.toISOString() : null,
      votingAutoStartAt: result.votingAutoStartAt
        ? result.votingAutoStartAt.toISOString()
        : null,
      chatType: result.chatType,
    };
  }
}
