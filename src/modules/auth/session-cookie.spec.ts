import type { Response } from 'express';
import { vi } from 'vitest';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from './session-cookie.js';

describe('session-cookie', () => {
  it('development와 test가 아닌 환경(production, staging, 미설정 등)에서는 Secure 쿠키를 발급한다', () => {
    for (const nodeEnv of ['production', 'staging', '', undefined] as const) {
      const cookie = vi.fn();
      const clearCookie = vi.fn();
      const res = { cookie, clearCookie } as unknown as Response;

      setSessionCookie(res, 'raw-token', { nodeEnv });
      clearSessionCookie(res, { nodeEnv });

      expect(cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        'raw-token',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          secure: true,
          path: '/api',
        }),
      );
      expect(clearCookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          secure: true,
          path: '/api',
        }),
      );
    }
  });

  it('development와 test 환경에서는 로컬 HTTP 통신을 위해 Secure를 끈다', () => {
    for (const nodeEnv of ['development', 'test'] as const) {
      const cookie = vi.fn();
      const res = { cookie } as unknown as Response;

      setSessionCookie(res, 'raw-token', { nodeEnv });

      expect(cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        'raw-token',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          secure: false,
          path: '/api',
        }),
      );
    }
  });

  it('sameSite가 none이면 development/test 환경에서도 Secure를 강제한다', () => {
    const cookie = vi.fn();
    const clearCookie = vi.fn();
    const res = { cookie, clearCookie } as unknown as Response;

    setSessionCookie(res, 'raw-token', { nodeEnv: 'test', sameSite: 'none' });
    clearSessionCookie(res, { nodeEnv: 'development', sameSite: 'NONE' });

    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'raw-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'none',
        secure: true,
        path: '/api',
      }),
    );
    expect(clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'none',
        secure: true,
        path: '/api',
      }),
    );
  });

  it('sameSite가 strict면 strict로 설정하고, 잘못된 값이면 503 예외를 던진다', () => {
    const cookie = vi.fn();
    const res = { cookie } as unknown as Response;

    setSessionCookie(res, 'raw-token', {
      nodeEnv: 'production',
      sameSite: 'strict',
    });
    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'raw-token',
      expect.objectContaining({
        sameSite: 'strict',
        secure: true,
      }),
    );

    expect(() =>
      setSessionCookie(res, 'raw-token', {
        nodeEnv: 'production',
        sameSite: 'invalid',
      }),
    ).toThrow('세션 쿠키 설정이 올바르지 않습니다.');
  });
});
