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
      'JPEG·PNG·WebP 이미지(**5 MiB 미만**, 최대 `5,242,879` 바이트)를 `multipart/form-data`(`file` 필드 1개)로 업로드하고, `POST /api/spaces` 또는 `POST /api/spaces/:roomId/profiles`에 전달할 공개 `photoUrl`을 반환합니다. 브라우저에서 `FormData`로 전송할 때는 `Content-Type` 헤더를 수동으로 지정하지 마세요(브라우저가 `boundary`를 자동 설정해야 함). 확장자·MIME 헤더가 아니라 실제 파일 바이너리(매직바이트)를 검사하며, 외부 저장소(Supabase Storage) 요청 타임아웃은 10초입니다. **주의: 외부 저장소 장애(502) 또는 설정 누락/오류(503) 시에도 보안상 응답 본문 `code`는 `INTERNAL_SERVER_ERROR`로 마스킹됩니다.**',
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
            'JPEG, PNG 또는 WebP 이미지 파일 (5 MiB 미만, 1개 파일만 허용, 필드명 `file` 필수, 바이너리 매직바이트 검증)',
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
      '파일 검증 실패(`VALIDATION_ERROR`, `details` 없음) 또는 multipart/form-data 파싱 오류(`BAD_REQUEST`, `details` 없음)',
    examples: {
      missingFile: {
        summary: '파일 누락 또는 빈 파일 (VALIDATION_ERROR)',
        value: {
          code: 'VALIDATION_ERROR',
          message: '업로드할 이미지 파일(file)을 첨부해 주세요.',
        },
      },
      unsupportedFormat: {
        summary:
          '지원하지 않는 이미지 형식 (VALIDATION_ERROR, SVG·텍스트 위장 포함)',
        value: {
          code: 'VALIDATION_ERROR',
          message: 'JPEG, PNG, WebP 이미지 파일만 업로드할 수 있습니다.',
        },
      },
      unexpectedField: {
        summary: '잘못된 multipart 필드명 (BAD_REQUEST, `file` 외 필드 전송)',
        value: {
          code: 'BAD_REQUEST',
          message: 'Unexpected file field - photo',
        },
      },
      tooManyFiles: {
        summary: '허용 파일 개수(1개) 초과 (BAD_REQUEST)',
        value: {
          code: 'BAD_REQUEST',
          message: 'Too many files',
        },
      },
      missingBoundary: {
        summary: 'multipart boundary 누락·손상 (BAD_REQUEST)',
        value: {
          code: 'BAD_REQUEST',
          message: 'Multipart: Boundary not found',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 413,
    description:
      '파일 크기가 5 MiB(`5,242,880` 바이트)에 도달하거나 초과함 (`PAYLOAD_TOO_LARGE`). 허용 최대 크기는 5 MiB 미만입니다. 주의: 리버스 프록시(Ingress)가 먼저 차단하는 경우 HTML/빈 본문 413이 올 수 있습니다.',
    example: {
      code: 'PAYLOAD_TOO_LARGE',
      message: 'File too large',
    },
  })
  @ApiErrorResponse({
    status: 415,
    description:
      '지원하지 않는 `multipart/*` 하위 타입 (`multipart/form-data` 외 요청) (`UNSUPPORTED_MEDIA_TYPE`)',
    example: {
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported content type',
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
    '이미지 저장소 환경 설정 누락 또는 잘못된 URL·프로토콜 설정 (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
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
