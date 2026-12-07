import { z } from 'zod';
import {
  nicknameSchema,
  photoUrlSchema,
  pinSchema,
  roomIdParamSchema,
  spaceNameSchema,
} from './space-validation.js';

export const createSpaceRequestSchema = z.object({
  spaceName: spaceNameSchema,
  scheduledAt: z.iso.datetime({
    offset: true,
    error: '올바른 약속 일시(ISO 8601)를 입력해 주세요.',
  }),
  expectedMembers: z
    .number({ error: '예상 인원을 입력해 주세요.' })
    .int('예상 인원은 정수여야 합니다.')
    .min(2, '모임 인원은 최소 2명이어야 합니다.')
    .max(8, '모임 인원은 최대 8명이어야 합니다.'),
  host: z.object({
    nickname: nicknameSchema,
    pin: pinSchema,
    photoUrl: photoUrlSchema,
  }),
});

export type CreateSpaceRequestBody = z.infer<typeof createSpaceRequestSchema>;
export { roomIdParamSchema };
