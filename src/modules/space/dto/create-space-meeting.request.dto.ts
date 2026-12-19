import { z } from 'zod';
import {
  expectedMembersSchema,
  futureScheduledAtSchema,
  meetingNameSchema,
} from './space-validation.js';

export const createSpaceMeetingRequestSchema = z
  .object({
    meetingName: meetingNameSchema,
    scheduledAt: futureScheduledAtSchema,
    expectedMembers: expectedMembersSchema.optional(),
  })
  .meta({
    description:
      '모임장 전용 기존 모임 공간 내 새 모임(회차) 생성 요청 본문 (`expectedMembers` 미전달 시 직전 모임의 예상 인원을 유지)',
    examples: [
      {
        meetingName: '신년 번개',
        scheduledAt: '2099-01-02T10:00:00+09:00',
        expectedMembers: 4,
      },
    ],
  });

export type CreateSpaceMeetingRequestBody = z.infer<
  typeof createSpaceMeetingRequestSchema
>;
