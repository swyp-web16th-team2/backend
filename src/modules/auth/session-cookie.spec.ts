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

  it('sameSite가 lax여도 CORS_ORIGINS에 허용된 localhost Origin 요청에는 SameSite=None; Secure를 발급·삭제한다', () => {
    const cookie = vi.fn();
    const clearCookie = vi.fn();
    const res = {
      cookie,
      clearCookie,
      req: { headers: { origin: 'http://localhost:5173' } },
    } as unknown as Response;

    setSessionCookie(res, 'raw-token', {
      nodeEnv: 'production',
      sameSite: 'lax',
      corsOriginsEnv: 'https://moit.seoul.kr,http://localhost:5173',
    });
    clearSessionCookie(res, {
      nodeEnv: 'production',
      sameSite: 'lax',
      corsOriginsEnv: 'https://moit.seoul.kr,http://localhost:5173',
    });

    expect(cookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'raw-token',
      expect.objectContaining({
        sameSite: 'none',
        secure: true,
        path: '/api',
      }),
    );
    expect(clearCookie).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.objectContaining({
        sameSite: 'none',
        secure: true,
        path: '/api',
      }),
    );
  });

  it('비로컬호스트·미허용 Origin이나 sameSite=strict 설정에는 SameSite=None으로 완화하지 않는다', () => {
    const cases = [
      {
        origin: 'https://moit.seoul.kr',
        sameSite: 'lax',
        corsOriginsEnv: 'https://moit.seoul.kr,http://localhost:5173',
        expectedSameSite: 'lax',
      },
      {
        origin: 'http://localhost:9999',
        sameSite: 'lax',
        corsOriginsEnv: 'https://moit.seoul.kr,http://localhost:5173',
        expectedSameSite: 'lax',
      },
      {
        origin: 'http://localhost:5173',
        sameSite: 'lax',
        corsOriginsEnv: 'https://moit.seoul.kr',
        expectedSameSite: 'lax',
      },
      {
        origin: 'http://localhost.evil.com:5173',
        sameSite: 'lax',
        corsOriginsEnv: 'http://localhost.evil.com:5173',
        expectedSameSite: 'lax',
      },
      {
        origin: 'http://localhost:5173',
        sameSite: 'strict',
        corsOriginsEnv: 'http://localhost:5173',
        expectedSameSite: 'strict',
      },
    ] as const;

    for (const testCase of cases) {
      const cookie = vi.fn();
      const res = { cookie } as unknown as Response;

      setSessionCookie(res, 'raw-token', {
        nodeEnv: 'production',
        sameSite: testCase.sameSite,
        origin: testCase.origin,
        corsOriginsEnv: testCase.corsOriginsEnv,
      });

      expect(cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        'raw-token',
        expect.objectContaining({
          sameSite: testCase.expectedSameSite,
          secure: true,
        }),
      );
    }
  });
});
