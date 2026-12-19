import { z } from 'zod';
import { scheduledAtSchema, spaceNameSchema } from './space-validation.js';

export const updateSpaceSettingsRequestSchema = z
  .object({
    spaceName: spaceNameSchema.optional(),
    meetingName: spaceNameSchema
      .meta({
        description:
          '현재 모임(약속) 이름 (앞뒤 공백 제거 후 사용자 인식 문자(grapheme) 2~8자, ENDED 회차 수정 시 409)',
        examples: ['연말 송년회'],
      })
      .optional(),
    scheduledAt: scheduledAtSchema
      .meta({
        description:
          '현재 모임 약속 일시 (타임존 오프셋 포함 ISO 8601 형식 필수, 새 일시 변경 시 현재 시각 이후만 허용, 예: `2099-12-25T18:00:00+09:00`, ENDED 회차 수정 시 409)',
        examples: ['2099-12-25T18:00:00+09:00'],
      })
      .optional(),
  })
  .refine(
    (body) =>
      body.spaceName !== undefined ||
      body.meetingName !== undefined ||
      body.scheduledAt !== undefined,
    {
      message:
        '수정할 모임 설정(공간명, 모임명, 약속 일시)을 하나 이상 입력해 주세요.',
    },
  )
  .meta({
    description:
      '모임장 전용 모임 설정 수정 요청 (`spaceName`, `meetingName`, `scheduledAt` 중 최소 1개 필수)',
  });

export type UpdateSpaceSettingsRequestBody = z.infer<
  typeof updateSpaceSettingsRequestSchema
>;
