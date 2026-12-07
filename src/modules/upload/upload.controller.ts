import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import {
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiMaskedServerErrorResponse,
  ApiRateLimitErrorResponse,
  rateLimitSuccessHeaders,
} from '../../common/swagger/api-error-responses.decorator.js';
import { UploadProfilePhotoResponseDto } from './dto/upload-profile-photo.response.dto.js';
import {
  detectImageFormat,
  MAX_PROFILE_PHOTO_BYTES,
} from './image-magic-bytes.js';
import { SupabaseStorageService } from './supabase-storage.service.js';

export interface UploadedPhotoFile {
  buffer?: Buffer;
  size?: number;
}

@ApiTags('Upload')
@Controller('uploads')
export class UploadController {
  constructor(
    private readonly supabaseStorageService: SupabaseStorageService,
  ) {}

  @Post('profile-photo')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RateLimitGuard)
  @RateLimit({
    keyPrefix: 'profile-photo-upload',
    limit: 10,
    windowMs: 60_000,
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_PROFILE_PHOTO_BYTES, files: 1 },
    }),
  )
  @ApiOperation({
    summary: '프로필 사진 이미지 업로드',
    description:
      'JPEG·PNG·WebP 이미지(최대 5MB)를 `multipart/form-data`(`file` 필드)로 업로드하고, `POST /api/spaces` 또는 `POST /api/spaces/:roomId/profiles`에 전달할 공개 `photoUrl`을 반환합니다. 확장자·MIME 헤더가 아니라 실제 파일 바이너리(매직바이트)를 검사하며, 외부 저장소 업로드 타임아웃은 10초입니다. **주의: 외부 저장소 장애(502) 또는 설정 누락(503) 시에도 보안상 응답 본문 `code`는 `INTERNAL_SERVER_ERROR`로 마스킹됩니다.**',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description:
            'JPEG, PNG 또는 WebP 이미지 파일 (최대 5MB, 바이너리 매직바이트 검증)',
        },
      },
    },
  })
  @ApiCreatedResponse({
    description: '업로드 완료 및 공개 이미지 URL 반환',
    type: UploadProfilePhotoResponseDto,
    headers: rateLimitSuccessHeaders(10),
  })
  @ApiErrorResponse({
    status: 400,
    description:
      '파일이 비어 있거나 지원하지 않는 이미지 형식 (`VALIDATION_ERROR`, `details` 없음)',
    examples: {
      missingFile: {
        summary: '파일 누락 또는 빈 파일',
        value: {
          code: 'VALIDATION_ERROR',
          message: '업로드할 이미지 파일(file)을 첨부해 주세요.',
        },
      },
      unsupportedFormat: {
        summary: '지원하지 않는 이미지 형식 (SVG·텍스트 등 위장 파일 포함)',
        value: {
          code: 'VALIDATION_ERROR',
          message: 'JPEG, PNG, WebP 이미지 파일만 업로드할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 413,
    description:
      '파일 크기가 5MB를 초과함 (`PAYLOAD_TOO_LARGE`). 주의: Nginx/Ingress가 먼저 차단하는 경우 HTML/빈 본문 413이 올 수 있습니다.',
    example: {
      code: 'PAYLOAD_TOO_LARGE',
      message: 'File too large',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 10 })
  @ApiInternalServerErrorDocResponse()
  @ApiMaskedServerErrorResponse(
    502,
    '외부 이미지 저장소(Supabase Storage) 업로드 실패 또는 10초 타임아웃. HTTP 상태는 502이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
  )
  @ApiMaskedServerErrorResponse(
    503,
    '이미지 저장소 환경 설정 누락. HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
  )
  async uploadProfilePhoto(
    @UploadedFile() file?: UploadedPhotoFile,
  ): Promise<UploadProfilePhotoResponseDto> {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        '업로드할 이미지 파일(file)을 첨부해 주세요.',
      );
    }

    const detected = detectImageFormat(file.buffer);
    if (!detected) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'JPEG, PNG, WebP 이미지 파일만 업로드할 수 있습니다.',
      );
    }

    const photoUrl = await this.supabaseStorageService.uploadProfilePhoto(
      file.buffer,
      detected,
    );

    return { photoUrl };
  }
}
