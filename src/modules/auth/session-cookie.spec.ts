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
});
