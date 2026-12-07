import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nestjs-cls/transactional', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@nestjs-cls/transactional')>();
  return {
    ...actual,
    Transactional:
      () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
        descriptor,
  };
});

import {
  AppException,
  type ErrorResponseBody,
} from '../../common/exceptions/app.exception.js';
import type { MeProfileRepository } from './me-profile.repository.js';
import { MeProfileService } from './me-profile.service.js';

describe('MeProfileService', () => {
  it('닉네임·사진을 수정해 반환한다', async () => {
    const updateProfile = vi.fn(async () => ({
      id: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
      joinedAt: new Date('2026-12-07T01:00:00.000Z'),
    }));

    const service = new MeProfileService({
      updateProfile,
    } as unknown as MeProfileRepository);

    const updated = await service.updateMyProfile({
      profileId: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
    });

    expect(updateProfile).toHaveBeenCalledWith({
      profileId: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
    });
    expect(updated.nickname).toBe('군고구마');
    expect(updated.photoUrl).toBeNull();
  });

  it('대상 프로필이 없으면 401 UNAUTHENTICATED를 던진다', async () => {
    const updateProfile = vi.fn(async () => null);
    const service = new MeProfileService({
      updateProfile,
    } as unknown as MeProfileRepository);

    try {
      await service.updateMyProfile({
        profileId: 'missing-profile',
        spaceId: 'space-1',
        nickname: '새이름',
      });
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appError = error as AppException;
      expect(appError.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect((appError.getResponse() as ErrorResponseBody).code).toBe(
        'UNAUTHENTICATED',
      );
    }
  });
});
