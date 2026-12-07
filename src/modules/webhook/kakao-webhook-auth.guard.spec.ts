import { type ExecutionContext, HttpStatus } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AppException,
  type ErrorResponseBody,
} from '../../common/exceptions/app.exception.js';
import { KakaoWebhookAuthGuard } from './kakao-webhook-auth.guard.js';

function createContext(authorizationHeader?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers:
          authorizationHeader === undefined
            ? {}
            : { authorization: authorizationHeader },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('KakaoWebhookAuthGuard', () => {
  const originalKey = process.env.KAKAO_ADMIN_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.KAKAO_ADMIN_KEY;
    } else {
      process.env.KAKAO_ADMIN_KEY = originalKey;
    }
  });

  it('KAKAO_ADMIN_KEY가 비어 있으면 503(fail-closed)을 던진다', () => {
    process.env.KAKAO_ADMIN_KEY = '   ';
    const guard = new KakaoWebhookAuthGuard();

    try {
      guard.canActivate(createContext('KakaoAK any-key'));
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appError = error as AppException;
      expect(appError.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect((appError.getResponse() as ErrorResponseBody).code).toBe(
        'KAKAO_WEBHOOK_NOT_CONFIGURED',
      );
    }
  });

  it('Authorization 헤더가 없거나 KakaoAK 형식이 아니거나 키가 틀리면 401을 던진다', () => {
    process.env.KAKAO_ADMIN_KEY = 'test-admin-secret';
    const guard = new KakaoWebhookAuthGuard();

    for (const header of [
      undefined,
      '',
      'Bearer test-admin-secret',
      'KakaoAK wrong-secret',
      'KakaoAK',
    ]) {
      try {
        guard.canActivate(createContext(header));
        expect.unreachable(`expected 401 for header ${String(header)}`);
      } catch (error) {
        expect(error).toBeInstanceOf(AppException);
        const appError = error as AppException;
        expect(appError.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
        expect((appError.getResponse() as ErrorResponseBody).code).toBe(
          'KAKAO_WEBHOOK_UNAUTHORIZED',
        );
      }
    }
  });

  it('Authorization: KakaoAK <키>가 일치하면 true를 반환한다', () => {
    process.env.KAKAO_ADMIN_KEY = 'test-admin-secret';
    const guard = new KakaoWebhookAuthGuard();

    expect(guard.canActivate(createContext('KakaoAK test-admin-secret'))).toBe(
      true,
    );
    expect(
      guard.canActivate(createContext('kakaoak  test-admin-secret ')),
    ).toBe(true);
  });
});
