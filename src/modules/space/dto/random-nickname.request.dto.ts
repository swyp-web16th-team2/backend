import { z } from 'zod';
import { roomIdParamSchema } from './space-validation.js';

export const randomNicknameQuerySchema = z.object({
  roomId: roomIdParamSchema.optional().meta({
    description:
      '모임 공간 ID (UUID, 선택 입력 — 전달 시 해당 공간 기존 참여자 닉네임과 겹치지 않는 닉네임을 생성합니다)',
  }),
});

export type RandomNicknameQuery = z.infer<typeof randomNicknameQuerySchema>;
