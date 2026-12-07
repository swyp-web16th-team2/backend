import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../../common/exceptions/app.exception.js';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(actual: string, expected: string): boolean {
  return timingSafeEqual(sha256(actual), sha256(expected));
}

function extractKakaoAdminKeyToken(
  authorizationHeader: string | undefined,
): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }

  const match = /^KakaoAK\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return null;
  }

  const token = match[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

@Injectable()
export class KakaoWebhookAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedKey = process.env.KAKAO_ADMIN_KEY?.trim() ?? '';
    if (expectedKey.length === 0) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'KAKAO_WEBHOOK_NOT_CONFIGURED',
        '카카오 웹훅 어드민 키가 설정되지 않았습니다.',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader =
      typeof request?.headers?.authorization === 'string'
        ? request.headers.authorization
        : undefined;
    const providedToken = extractKakaoAdminKeyToken(rawHeader);

    if (!providedToken || !safeEqual(providedToken, expectedKey)) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'KAKAO_WEBHOOK_UNAUTHORIZED',
        '유효하지 않은 카카오 웹훅 인증입니다.',
      );
    }

    return true;
  }
}
