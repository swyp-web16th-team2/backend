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
    examples: [
      {
        nickname: '민수',
        pin: '0123',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
      },
    ],
  });

export type JoinSpaceRequestBody = z.infer<typeof joinSpaceRequestSchema>;

export const loginSessionRequestSchema = z
  .object({
    profileId: profileIdSchema,
    pin: pinSchema,
  })
  .meta({
    description: '기존 모임원 PIN 재입장 요청 본문',
    examples: [
      {
        profileId: '770e8400-e29b-41d4-a716-446655440000',
        pin: '0123',
      },
    ],
  });

export type LoginSessionRequestBody = z.infer<typeof loginSessionRequestSchema>;
