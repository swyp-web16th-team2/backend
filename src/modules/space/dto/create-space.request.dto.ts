import { z } from 'zod';
import {
  nicknameSchema,
  photoUrlSchema,
  pinSchema,
  roomIdParamSchema,
  spaceNameSchema,
} from './space-validation.js';

export const createSpaceRequestSchema = z
  .object({
    spaceName: spaceNameSchema,
    scheduledAt: z.iso
      .datetime({
        offset: true,
        error: '올바른 약속 일시(ISO 8601)를 입력해 주세요.',
      })
      .meta({
        description:
          '모임 약속 일시 (타임존 오프셋 포함 ISO 8601 형식 필수, 예: `2026-12-20T18:00:00+09:00` → 응답은 UTC `2026-12-20T09:00:00.000Z`로 반환). 오프셋이 없는 `<input type="datetime-local">` 원문은 400으로 거부됩니다.',
        examples: ['2026-12-20T18:00:00+09:00'],
      }),
    expectedMembers: z
      .number({ error: '예상 인원을 입력해 주세요.' })
      .int('예상 인원은 정수여야 합니다.')
      .min(2, '모임 인원은 최소 2명이어야 합니다.')
      .max(8, '모임 인원은 최대 8명이어야 합니다.')
      .meta({
        description:
          '모임장이 설정하는 목표 예상 인원 (2~8명 정수, 실제 공간 최대 입장 정원은 8명 고정)',
        examples: [4],
      }),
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
        scheduledAt: '2026-12-20T18:00:00+09:00',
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
