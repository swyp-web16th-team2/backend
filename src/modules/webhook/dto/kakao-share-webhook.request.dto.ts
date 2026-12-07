import { z } from 'zod';
import { roomIdParamSchema } from '../../space/dto/create-space.request.dto.js';

export const kakaoShareWebhookRequestSchema = z
  .object({
    shareRequestId: roomIdParamSchema.meta({
      description:
        '모임 공간 ID (UUID) — 프론트엔드가 카카오 공유 SDK `serverCallbackArgs.shareRequestId`로 전달한 값',
      examples: ['550e8400-e29b-41d4-a716-446655440000'],
    }),
    CHAT_TYPE: z
      .string()
      .trim()
      .min(1)
      .optional()
      .meta({
        description:
          '카카오톡 공유 채팅방 유형 (선택, 예: DirectChat, MultiChat, MemoChat, OpenDirectChat, OpenMultiChat)',
        examples: ['DirectChat'],
      }),
    HASH_CHAT_ID: z
      .string()
      .trim()
      .min(1)
      .optional()
      .meta({
        description: '카카오가 전달하는 채팅방 해시 ID (선택)',
        examples: ['hash-chat-id-example'],
      }),
  })
  .meta({
    description:
      '카카오톡 공유 웹훅 요청 본문 (JSON 또는 application/x-www-form-urlencoded)',
  });

export type KakaoShareWebhookRequestBody = z.infer<
  typeof kakaoShareWebhookRequestSchema
>;
