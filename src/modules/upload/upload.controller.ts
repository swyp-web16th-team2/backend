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
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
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
      'JPEG·PNG·WebP 이미지(최대 5MB)를 업로드하고 POST /api/spaces 또는 POST /api/spaces/:roomId/profiles에 전달할 photoUrl을 반환합니다.',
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
          description: 'JPEG, PNG 또는 WebP 이미지 파일 (최대 5MB)',
        },
      },
    },
  })
  @ApiCreatedResponse({
    description: '업로드 완료 및 공개 이미지 URL 반환',
    type: UploadProfilePhotoResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      '파일이 비어 있거나 지원하지 않는 이미지 형식 (VALIDATION_ERROR)',
  })
  @ApiPayloadTooLargeResponse({
    description: '파일 크기가 5MB를 초과함 (PAYLOAD_TOO_LARGE)',
  })
  @ApiTooManyRequestsResponse({
    description: '요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
  })
  @ApiBadGatewayResponse({
    description: '외부 이미지 저장소 업로드 실패 (STORAGE_UPLOAD_FAILED)',
  })
  @ApiServiceUnavailableResponse({
    description: '이미지 저장소 설정 누락 (STORAGE_NOT_CONFIGURED)',
  })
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
