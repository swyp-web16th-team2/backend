import { z } from 'zod';
import {
  nicknameSchema,
  photoUrlSchema,
} from '../../space/dto/space-validation.js';

const updatePhotoUrlSchema = photoUrlSchema.meta({
  description:
    '프로필 이미지 URL (선택 입력, `null` 전달 시 사진 삭제, 필드 생략 시 기존 사진 유지, `/api/uploads/profile-photo`로 발급된 Supabase Storage 공개 URL만 허용)',
});

export const updateMeProfileRequestSchema = z
  .object({
    nickname: nicknameSchema.optional(),
    photoUrl: updatePhotoUrlSchema,
  })
  .refine(
    (body) => body.nickname !== undefined || body.photoUrl !== undefined,
    {
      message:
        '수정할 프로필 정보(닉네임 또는 사진)를 하나 이상 입력해 주세요.',
    },
  )
  .meta({
    description:
      '내 프로필 수정 요청 (`nickname`, `photoUrl` 중 최소 1개 필수. `photoUrl`에 `null`을 보내면 프로필 사진을 삭제하고, 필드를 생략하면 기존 값을 유지합니다)',
  });

export type UpdateMeProfileRequestBody = z.infer<
  typeof updateMeProfileRequestSchema
>;
