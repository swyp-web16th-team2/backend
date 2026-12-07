import { z } from 'zod';
import {
  nicknameSchema,
  photoUrlSchema,
  pinSchema,
  profileIdSchema,
} from './space-validation.js';

export const joinSpaceRequestSchema = z
  .object({
    nickname: nicknameSchema,
    pin: pinSchema,
    photoUrl: photoUrlSchema,
  })
  .meta({
    description: '초대 링크 신규 모임원 참가 요청 본문',
  });

export type JoinSpaceRequestBody = z.infer<typeof joinSpaceRequestSchema>;

export const loginSessionRequestSchema = z
  .object({
    profileId: profileIdSchema,
    pin: pinSchema,
  })
  .meta({
    description: '기존 모임원 PIN 재입장 요청 본문',
  });

export type LoginSessionRequestBody = z.infer<typeof loginSessionRequestSchema>;
