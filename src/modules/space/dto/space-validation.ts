import { z } from 'zod';
import { countGraphemes } from '../../../common/validation/grapheme-length.js';

const DEFAULT_SUPABASE_URL = 'https://yiuhwvartiqlgtsuidag.supabase.co';
const DEFAULT_SUPABASE_STORAGE_BUCKET = 'profile-photos';
const PROFILE_PHOTO_FILENAME_PATTERN = /^[A-Za-z0-9._-]+$/;

export function isAllowedProfilePhotoUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    return false;
  }

  const rawBaseUrl =
    process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') ||
    DEFAULT_SUPABASE_URL;
  let baseUrl: URL;
  try {
    baseUrl = new URL(rawBaseUrl);
  } catch {
    return false;
  }

  if (baseUrl.protocol !== 'https:' && baseUrl.protocol !== 'http:') {
    return false;
  }

  if (parsed.origin !== baseUrl.origin) {
    return false;
  }

  const bucket = encodeURIComponent(
    process.env.SUPABASE_STORAGE_BUCKET?.trim() ||
      DEFAULT_SUPABASE_STORAGE_BUCKET,
  );
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const expectedPrefix = `${basePath}/storage/v1/object/public/${bucket}/profiles/`;
  if (!parsed.pathname.startsWith(expectedPrefix)) {
    return false;
  }

  const fileName = parsed.pathname.slice(expectedPrefix.length);
  return (
    fileName.length > 0 &&
    !fileName.includes('..') &&
    PROFILE_PHOTO_FILENAME_PATTERN.test(fileName)
  );
}

function buildMeetingNameSchema(description: string, examples: string[]) {
  return z
    .string({ error: '모임 이름을 입력해 주세요.' })
    .trim()
    .overwrite((v) => v.normalize('NFC'))
    .refine((v) => countGraphemes(v) >= 2 && countGraphemes(v) <= 8, {
      message: '모임 이름은 2자 이상 8자 이하로 입력해 주세요.',
    })
    .meta({ description, examples });
}

export const spaceNameSchema = buildMeetingNameSchema(
  '모임 공간 및 첫 모임 이름 (앞뒤 공백 제거 및 NFC 정규화 후 사용자 인식 문자(grapheme) 2~8자, 이모지 1개는 1자로 계산)',
  ['강남번개'],
);

export const meetingNameSchema = buildMeetingNameSchema(
  '모임(약속) 이름 (앞뒤 공백 제거 및 NFC 정규화 후 사용자 인식 문자(grapheme) 2~8자, 이모지 1개는 1자로 계산)',
  ['신년 번개'],
);

export const PAST_SCHEDULED_AT_REASON =
  '약속 일시는 현재 시각 이후여야 합니다.';

export const scheduledAtSchema = z.iso
  .datetime({
    offset: true,
    error: '올바른 약속 일시(ISO 8601)를 입력해 주세요.',
  })
  .meta({
    description:
      '모임 약속 일시 (타임존 오프셋 포함 ISO 8601 형식 및 현재 시각 이후 필수, 예: `2099-12-20T18:00:00+09:00` → 응답은 UTC `2099-12-20T09:00:00.000Z`로 반환). 오프셋이 없거나 현재 시각 이하인 값은 400으로 거부됩니다.',
    examples: ['2099-12-20T18:00:00+09:00'],
  });

export const futureScheduledAtSchema = scheduledAtSchema.refine(
  (value) => Date.parse(value) > Date.now(),
  { message: PAST_SCHEDULED_AT_REASON },
);

export const expectedMembersSchema = z
  .number({ error: '예상 인원을 입력해 주세요.' })
  .int('예상 인원은 정수여야 합니다.')
  .min(2, '모임 인원은 최소 2명이어야 합니다.')
  .max(8, '모임 인원은 최대 8명이어야 합니다.')
  .meta({
    description:
      '모임장이 설정하는 목표 예상 인원 (2~8명 정수, 실제 공간 최대 입장 정원은 8명 고정)',
    examples: [4],
  });

export const nicknameSchema = z
  .string({ error: '닉네임을 입력해 주세요.' })
  .trim()
  .overwrite((v) => v.normalize('NFC'))
  .refine((v) => countGraphemes(v) >= 2 && countGraphemes(v) <= 8, {
    message: '닉네임은 2자 이상 8자 이하로 입력해 주세요.',
  })
  .meta({
    description:
      '모임 공간 내 참여자 닉네임 (앞뒤 공백 제거 및 NFC 정규화 후 사용자 인식 문자(grapheme) 2~8자, 이모지 1개는 1자로 계산, 공간 내 중복 불가)',
    examples: ['윤하'],
  });

export const pinSchema = z
  .string({ error: '4자리 PIN을 입력해 주세요.' })
  .trim()
  .regex(/^[0-9]{4}$/, 'PIN은 숫자 4자리여야 합니다.')
  .meta({
    description:
      '재입장 인증용 숫자 4자리 PIN (앞뒤 공백 제거 후 숫자 4자리, 앞자리 `0`이 사라지지 않도록 반드시 문자열로 전송)',
    examples: ['0123'],
  });

export const photoUrlSchema = z
  .url({ error: '올바른 프로필 이미지 URL을 입력해 주세요.' })
  .refine((v) => isAllowedProfilePhotoUrl(v), {
    message:
      '업로드 API(`/api/uploads/profile-photo`)로 발급된 프로필 이미지 URL만 사용할 수 있습니다.',
  })
  .nullable()
  .optional()
  .meta({
    description:
      '프로필 이미지 URL (선택 입력, `null` 또는 생략 시 기본 프로필, `POST /api/uploads/profile-photo`로 업로드된 Supabase Storage 공개 URL만 허용)',
    examples: [
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
    ],
  });

export const roomIdParamSchema = z
  .uuid('올바른 모임 공간 ID(UUID)가 아닙니다.')
  .meta({
    description: '모임 공간 고유 ID (UUID)',
    examples: ['550e8400-e29b-41d4-a716-446655440000'],
  });

export const profileIdSchema = z
  .uuid('올바른 프로필 ID(UUID)가 아닙니다.')
  .meta({
    description:
      '재입장할 기존 모임원 프로필 ID (UUID, `GET /api/spaces/:roomId/profiles`에서 조회)',
    examples: ['770e8400-e29b-41d4-a716-446655440000'],
  });
