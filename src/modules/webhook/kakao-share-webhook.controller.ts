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
  ApiConsumes,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiMaskedServerErrorResponse,
  ApiValidationErrorResponse,
} from '../../common/swagger/api-error-responses.decorator.js';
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
  @ApiSecurity('kakao_admin_key')
  @ApiConsumes('application/json', 'application/x-www-form-urlencoded')
  @ApiOperation({
    summary: '카카오톡 공유 웹훅 수신 (카카오 서버 콜백 전용)',
    description:
      '**프론트엔드에서 직접 호출하는 API가 아니며**, 카카오 플랫폼 서버가 카카오톡 공유 완료 후 전송하는 콜백(JSON 또는 `application/x-www-form-urlencoded`)을 수신합니다. 프론트엔드는 ① `kakao:share:success` 리스너 등록 → ② Socket.IO 연결 → ③ `kakao:share:subscribe`에 **문자열 `roomId`** emit 후 `{ subscribed: true, spaceId }` ack 확인 → ④ 카카오 공유 SDK 호출 시 `serverCallbackArgs: { shareRequestId: roomId }` 전달 순서로 연동하세요. `X-Kakao-Resource-ID`, `CHAT_TYPE`, `HASH_CHAT_ID`는 카카오 콜백 사양상 전달될 수 있지만 서버 구현상 선택 값입니다(중복 방지는 `X-Kakao-Resource-ID`가 있고 Redis가 300ms 내 응답할 때만 동작).',
  })
  @ApiHeader({
    name: 'X-Kakao-Resource-ID',
    required: false,
    description:
      '카카오 웹훅 고유 리소스 ID (선택, 24시간 Redis 중복 재전송 방지용 — 헤더 누락·Redis 미준비/300ms 타임아웃 시 fail-open으로 통과)',
    example: 'kakao-resource-id-12345',
  })
  @ApiOkResponse({
    description: '웹훅 처리 완료 (최초 처리 또는 중복 재전송)',
    type: KakaoShareWebhookResponseDto,
    examples: {
      processed: {
        summary: '정상 처리 완료 (Socket.IO kakao:share:success 전파)',
        value: {
          duplicate: false,
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          sharedAt: '2026-12-07T06:00:00.000Z',
          votingAutoStartAt: '2026-12-09T06:00:00.000Z',
          chatType: 'DirectChat',
        },
      },
      duplicate: {
        summary: '동일 X-Kakao-Resource-ID 재전송 (소켓 이벤트 미발행)',
        value: {
          duplicate: true,
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: null,
          sharedAt: null,
          votingAutoStartAt: null,
          chatType: 'DirectChat',
        },
      },
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'shareRequestId',
        reason: '올바른 모임 공간 ID(UUID)가 아닙니다.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiErrorResponse({
    status: 401,
    description: 'KakaoAK 인증 실패 (`KAKAO_WEBHOOK_UNAUTHORIZED`)',
    example: {
      code: 'KAKAO_WEBHOOK_UNAUTHORIZED',
      message: '유효하지 않은 카카오 웹훅 인증입니다.',
    },
  })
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
    description: '이미 투표가 마감된 모임 (`MEETING_SHARE_CLOSED`)',
    example: {
      code: 'MEETING_SHARE_CLOSED',
      message: '이미 투표가 마감된 모임은 초대 링크를 공유할 수 없습니다.',
    },
  })
  @ApiInternalServerErrorDocResponse()
  @ApiMaskedServerErrorResponse(
    503,
    '서버에 `KAKAO_ADMIN_KEY`가 설정되지 않아 fail-closed 차단됨. HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
  )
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
