import { z } from 'zod';
import {
  nicknameSchema,
  photoUrlSchema,
  pinSchema,
  profileIdSchema,
} from './space-validation.js';

export const joinSpaceRequestSchema = z.object({
  nickname: nicknameSchema,
  pin: pinSchema,
  photoUrl: photoUrlSchema,
});

export type JoinSpaceRequestBody = z.infer<typeof joinSpaceRequestSchema>;

export const loginSessionRequestSchema = z.object({
  profileId: profileIdSchema,
  pin: pinSchema,
});

export type LoginSessionRequestBody = z.infer<typeof loginSessionRequestSchema>;
