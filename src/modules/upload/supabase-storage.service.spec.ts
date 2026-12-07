import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import { SupabaseStorageService } from './supabase-storage.service.js';

describe('SupabaseStorageService', () => {
  it('SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY가 없으면 503 STORAGE_NOT_CONFIGURED를 던진다', async () => {
    const service = new SupabaseStorageService();
    const err = await service
      .uploadProfilePhoto(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        { ext: 'png', mimeType: 'image/png' },
        { supabaseUrl: '', serviceRoleKey: '', bucket: 'profile-photos' },
      )
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'STORAGE_NOT_CONFIGURED',
    });
  });

  it('정상 업로드 시 Supabase Storage API를 호출하고 공개 photoUrl을 반환한다', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
    });
    const service = new SupabaseStorageService();

    const photoUrl = await service.uploadProfilePhoto(
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      { ext: 'jpg', mimeType: 'image/jpeg' },
      {
        supabaseUrl: 'https://example.supabase.co/',
        serviceRoleKey: 'secret-service-key',
        bucket: 'profile-photos',
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(requestUrl).toMatch(
      /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/profile-photos\/profiles\/[0-9a-f-]+\.jpg$/,
    );
    expect(requestInit.method).toBe('POST');
    expect(requestInit.headers).toMatchObject({
      Authorization: 'Bearer secret-service-key',
      apikey: 'secret-service-key',
      'Content-Type': 'image/jpeg',
      'x-upsert': 'false',
    });
    expect(photoUrl).toMatch(
      /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/public\/profile-photos\/profiles\/[0-9a-f-]+\.jpg$/,
    );
  });

  it('업스트림 오류가 발생하면 키를 노출하지 않고 502 STORAGE_UPLOAD_FAILED를 던진다', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: vi.fn().mockResolvedValue('internal error'),
    });
    const service = new SupabaseStorageService();

    const err = await service
      .uploadProfilePhoto(
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        { ext: 'jpg', mimeType: 'image/jpeg' },
        {
          supabaseUrl: 'https://example.supabase.co',
          serviceRoleKey: 'secret-service-key',
          bucket: 'profile-photos',
          fetchFn: fetchMock as unknown as typeof fetch,
        },
      )
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'STORAGE_UPLOAD_FAILED',
    });
    expect(JSON.stringify((err as AppException).getResponse())).not.toContain(
      'secret-service-key',
    );
  });
});
