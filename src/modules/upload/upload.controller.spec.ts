import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { SupabaseStorageService } from './supabase-storage.service.js';
import { UploadController } from './upload.controller.js';

describe('UploadController', () => {
  it('파일이 없거나 지원하지 않는 매직바이트면 400 VALIDATION_ERROR를 던진다', async () => {
    const uploadProfilePhoto = vi.fn();
    const storageService = {
      uploadProfilePhoto,
    } as unknown as SupabaseStorageService;
    const controller = new UploadController(storageService);

    const missingErr = await controller
      .uploadProfilePhoto(undefined)
      .catch((error: unknown) => error);
    expect(missingErr).toBeInstanceOf(AppException);
    expect((missingErr as AppException).getStatus()).toBe(
      HttpStatus.BAD_REQUEST,
    );
    expect((missingErr as AppException).getResponse()).toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    const invalidErr = await controller
      .uploadProfilePhoto({
        buffer: Buffer.from('<svg></svg>', 'utf8'),
        size: 11,
      })
      .catch((error: unknown) => error);
    expect(invalidErr).toBeInstanceOf(AppException);
    expect((invalidErr as AppException).getStatus()).toBe(
      HttpStatus.BAD_REQUEST,
    );
    expect((invalidErr as AppException).getResponse()).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(uploadProfilePhoto).not.toHaveBeenCalled();
  });

  it('유효한 PNG 이미지를 업로드하고 { photoUrl }만 반환한다', async () => {
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const uploadProfilePhoto = vi
      .fn()
      .mockResolvedValue(
        'https://example.supabase.co/storage/v1/object/public/profile-photos/profiles/abc.png',
      );
    const storageService = {
      uploadProfilePhoto,
    } as unknown as SupabaseStorageService;
    const controller = new UploadController(storageService);

    const response = await controller.uploadProfilePhoto({
      buffer: pngBuffer,
      size: pngBuffer.length,
    });

    expect(uploadProfilePhoto).toHaveBeenCalledWith(pngBuffer, {
      ext: 'png',
      mimeType: 'image/png',
    });
    expect(response).toEqual({
      photoUrl:
        'https://example.supabase.co/storage/v1/object/public/profile-photos/profiles/abc.png',
    });
  });
});
