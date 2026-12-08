import { z } from 'zod';

export const meetingIdParamSchema = z.uuid(
  '올바른 모임 회차 ID(UUID)가 아닙니다.',
);
