import { z } from 'zod';
import {
  expectedMembersSchema,
  futureScheduledAtSchema,
  nicknameSchema,
  photoUrlSchema,
  pinSchema,
  roomIdParamSchema,
  spaceNameSchema,
} from './space-validation.js';

export const createSpaceRequestSchema = z
  .object({
    spaceName: spaceNameSchema,
    scheduledAt: futureScheduledAtSchema,
    expectedMembers: expectedMembersSchema,
    host: z
      .object({
        nickname: nicknameSchema,
        pin: pinSchema,
        photoUrl: photoUrlSchema,
      })
      .meta({
        description: '모임장(방장) 초기 프로필 및 PIN 정보',
      }),
  })
  .meta({
    description: '모임 공간 및 초기 모임 생성 요청 본문',
    examples: [
      {
        spaceName: '강남번개',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname: '윤하',
          pin: '0123',
          photoUrl:
            'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
        },
      },
    ],
  });

export type CreateSpaceRequestBody = z.infer<typeof createSpaceRequestSchema>;
export { roomIdParamSchema };
