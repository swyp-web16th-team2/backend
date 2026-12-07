import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { DetectedImageFormat } from './image-magic-bytes.js';

const DEFAULT_BUCKET = 'profile-photos';
const UPLOAD_TIMEOUT_MS = 10_000;

export interface SupabaseStorageUploadOptions {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  bucket?: string;
  fetchFn?: typeof fetch;
}

interface ResolvedStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
}

function resolveStorageConfig(
  options?: SupabaseStorageUploadOptions,
): ResolvedStorageConfig {
  const rawUrl = (
    options && 'supabaseUrl' in options
      ? options.supabaseUrl
      : process.env.SUPABASE_URL
  )
    ?.trim()
    .replace(/\/+$/, '');
  const serviceRoleKey = (
    options && 'serviceRoleKey' in options
      ? options.serviceRoleKey
      : process.env.SUPABASE_SERVICE_ROLE_KEY
  )?.trim();
  const bucket =
    (options && 'bucket' in options
      ? options.bucket
      : process.env.SUPABASE_STORAGE_BUCKET
    )?.trim() || DEFAULT_BUCKET;

  if (!rawUrl || !serviceRoleKey) {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'STORAGE_NOT_CONFIGURED',
      '파일 저장소 설정이 올바르지 않습니다.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'STORAGE_NOT_CONFIGURED',
      '파일 저장소 설정이 올바르지 않습니다.',
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'STORAGE_NOT_CONFIGURED',
      '파일 저장소 설정이 올바르지 않습니다.',
    );
  }

  return {
    supabaseUrl: rawUrl,
    serviceRoleKey,
    bucket,
  };
}

@Injectable()
export class SupabaseStorageService {
  private readonly logger = new Logger(SupabaseStorageService.name);

  async uploadProfilePhoto(
    buffer: Buffer,
    format: DetectedImageFormat,
    options?: SupabaseStorageUploadOptions,
  ): Promise<string> {
    const config = resolveStorageConfig(options);
    const objectPath = `profiles/${randomUUID()}.${format.ext}`;
    const encodedBucket = encodeURIComponent(config.bucket);
    const uploadUrl = `${config.supabaseUrl}/storage/v1/object/${encodedBucket}/${objectPath}`;
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    let response: Response;
    try {
      response = await fetchFn(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.serviceRoleKey}`,
          apikey: config.serviceRoleKey,
          'Content-Type': format.mimeType,
          'x-upsert': 'false',
        },
        body: new Uint8Array(buffer),
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        `Supabase Storage upload network error: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'STORAGE_UPLOAD_FAILED',
        '이미지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    if (!response.ok) {
      this.logger.error(
        `Supabase Storage upload failed with HTTP ${response.status}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'STORAGE_UPLOAD_FAILED',
        '이미지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    return `${config.supabaseUrl}/storage/v1/object/public/${encodedBucket}/${objectPath}`;
  }
}
