import { afterEach, describe, expect, it } from 'vitest';
import {
  isAllowedProfilePhotoUrl,
  nicknameSchema,
  photoUrlSchema,
  spaceNameSchema,
} from './space-validation.js';

describe('space-validation', () => {
  const originalUrl = process.env.SUPABASE_URL;
  const originalBucket = process.env.SUPABASE_STORAGE_BUCKET;

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = originalUrl;
    }
    if (originalBucket === undefined) {
      delete process.env.SUPABASE_STORAGE_BUCKET;
    } else {
      process.env.SUPABASE_STORAGE_BUCKET = originalBucket;
    }
  });

  it('닉네임과 모임 이름을 공백 제거 및 NFC 정규화한다', () => {
    const nfd = '\u110B\u1172\u11AB\u1112\u1161'; // 윤하 (NFD)
    expect(nicknameSchema.parse(`  ${nfd}  `)).toBe('윤하');
    expect(spaceNameSchema.parse(`  ${nfd}모임  `)).toBe('윤하모임');
  });

  it('photoUrl은 설정된 Supabase Storage profile-photos 경로만 허용한다', () => {
    process.env.SUPABASE_URL = 'https://yiuhwvartiqlgtsuidag.supabase.co';
    process.env.SUPABASE_STORAGE_BUCKET = 'profile-photos';

    const valid =
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png';
    expect(isAllowedProfilePhotoUrl(valid)).toBe(true);
    expect(photoUrlSchema.parse(valid)).toBe(valid);

    expect(
      photoUrlSchema.safeParse('https://evil.example/tracker.png').success,
    ).toBe(false);
    expect(
      photoUrlSchema.safeParse(
        'http://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/a.png',
      ).success,
    ).toBe(false);
    expect(
      photoUrlSchema.safeParse(
        'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/../secret.png',
      ).success,
    ).toBe(false);
    expect(photoUrlSchema.safeParse(`${valid}?token=leak`).success).toBe(false);
  });
});
