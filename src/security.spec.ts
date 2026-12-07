import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  createCsrfProtectionMiddleware,
  createSecurityHeadersMiddleware,
  isOriginAllowedForRequest,
} from './security.js';

function createMockRes() {
  const headers = new Map<string, string>();
  const statusFn = vi.fn();
  const jsonFn = vi.fn();
  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers.set(k.toLowerCase(), v);
    }),
    status: statusFn,
    json: jsonFn,
  } as unknown as Response;
  statusFn.mockReturnValue(res);
  return { res, headers, statusFn, jsonFn };
}

describe('security helpers', () => {
  it('허용된 Origin, same-origin, null/불허 Origin을 정확히 판별한다', () => {
    const allowed = [
      'http://localhost:5173',
      'https://swyp-web16th-team2.github.io',
    ];

    expect(
      isOriginAllowedForRequest(
        'https://swyp-web16th-team2.github.io',
        'swyp16th.duckdns.org',
        allowed,
      ),
    ).toBe(true);
    expect(
      isOriginAllowedForRequest(
        'https://swyp16th.duckdns.org',
        'swyp16th.duckdns.org',
        allowed,
      ),
    ).toBe(true);
    expect(
      isOriginAllowedForRequest(
        'https://attacker.example',
        'swyp16th.duckdns.org',
        allowed,
      ),
    ).toBe(false);
    expect(
      isOriginAllowedForRequest('null', 'swyp16th.duckdns.org', ['*']),
    ).toBe(false);
  });

  it('보안 헤더 미들웨어가 기본 헤더와 HTTPS HSTS를 설정한다', () => {
    const middleware = createSecurityHeadersMiddleware();
    const { res, headers } = createMockRes();
    const next = vi.fn();

    middleware(
      {
        secure: false,
        headers: { 'x-forwarded-proto': 'https' },
      } as unknown as Request,
      res,
      next,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    expect(headers.get('strict-transport-security')).toContain('max-age=');
  });

  it('CSRF 미들웨어는 비웹훅 폼 전송과 미허용 Origin을 차단하고 웹훅은 예외로 둔다', () => {
    const middleware = createCsrfProtectionMiddleware(
      'https://swyp-web16th-team2.github.io',
    );

    const formRes = createMockRes();
    const nextForm = vi.fn();
    middleware(
      {
        method: 'POST',
        originalUrl: '/api/spaces/room-1/share',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      } as unknown as Request,
      formRes.res,
      nextForm,
    );
    expect(nextForm).not.toHaveBeenCalled();
    expect(formRes.statusFn).toHaveBeenCalledWith(415);

    const originRes = createMockRes();
    const nextOrigin = vi.fn();
    middleware(
      {
        method: 'POST',
        originalUrl: '/api/spaces',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          host: 'swyp16th.duckdns.org',
        },
      } as unknown as Request,
      originRes.res,
      nextOrigin,
    );
    expect(nextOrigin).not.toHaveBeenCalled();
    expect(originRes.statusFn).toHaveBeenCalledWith(403);
    expect(originRes.jsonFn).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'CSRF_ORIGIN_DENIED' }),
    );

    const webhookRes = createMockRes();
    const nextWebhook = vi.fn();
    middleware(
      {
        method: 'POST',
        originalUrl: '/api/webhooks/kakao-share',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      } as unknown as Request,
      webhookRes.res,
      nextWebhook,
    );
    expect(nextWebhook).toHaveBeenCalledTimes(1);
  });
});
