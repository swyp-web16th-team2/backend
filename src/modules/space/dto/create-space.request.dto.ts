import { z } from 'zod';
import { countGraphemes } from '../../../common/validation/grapheme-length.js';

const spaceNameSchema = z
  .string({ error: '모임 이름을 입력해 주세요.' })
  .trim()
  .refine((v) => countGraphemes(v) >= 2 && countGraphemes(v) <= 8, {
    message: '모임 이름은 2자 이상 8자 이하로 입력해 주세요.',
  });

const nicknameSchema = z
  .string({ error: '닉네임을 입력해 주세요.' })
  .trim()
  .refine((v) => countGraphemes(v) >= 2 && countGraphemes(v) <= 8, {
    message: '닉네임은 2자 이상 8자 이하로 입력해 주세요.',
  });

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
    pin: z
      .string({ error: '4자리 PIN을 입력해 주세요.' })
      .trim()
      .regex(/^[0-9]{4}$/, 'PIN은 숫자 4자리여야 합니다.'),
    photoUrl: z
      .url({ error: '올바른 프로필 이미지 URL을 입력해 주세요.' })
      .refine((v) => /^https?:\/\//i.test(v), {
        message: '프로필 이미지 URL은 http 또는 https여야 합니다.',
      })
      .nullable()
      .optional(),
  }),
});

export type CreateSpaceRequestBody = z.infer<typeof createSpaceRequestSchema>;

export const roomIdParamSchema = z.uuid(
  '올바른 모임 공간 ID(UUID)가 아닙니다.',
);
