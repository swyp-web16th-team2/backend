import { z } from 'zod';
import { roomIdParamSchema } from '../../space/dto/create-space.request.dto.js';

export const kakaoShareWebhookRequestSchema = z.object({
  shareRequestId: roomIdParamSchema,
  CHAT_TYPE: z.string().trim().min(1).optional(),
  HASH_CHAT_ID: z.string().trim().min(1).optional(),
});

export type KakaoShareWebhookRequestBody = z.infer<
  typeof kakaoShareWebhookRequestSchema
>;
