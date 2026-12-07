import { HttpStatus } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AppException } from '../../common/exceptions/app.exception.js';

export const SESSION_COOKIE_NAME = 'swyp_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const DEV_NODE_ENVS = new Set(['development', 'test']);
const ALLOWED_SAME_SITES = new Set(['lax', 'strict', 'none']);

export type SessionCookieSameSite = 'lax' | 'strict' | 'none';

export interface SessionCookieEnvOptions {
  nodeEnv?: string;
  sameSite?: string;
}

function resolveSameSite(
  options?: SessionCookieEnvOptions,
): SessionCookieSameSite {
  const raw =
    options && 'sameSite' in options
      ? options.sameSite
      : process.env.SESSION_COOKIE_SAME_SITE;
  const normalized = raw?.trim().toLowerCase() ?? '';
  if (normalized.length === 0) {
    return 'lax';
  }
  if (ALLOWED_SAME_SITES.has(normalized)) {
    return normalized as SessionCookieSameSite;
  }
  throw new AppException(
    HttpStatus.SERVICE_UNAVAILABLE,
    'SESSION_COOKIE_CONFIG_INVALID',
    '세션 쿠키 설정이 올바르지 않습니다.',
  );
}

function baseCookieOptions(options?: SessionCookieEnvOptions): CookieOptions {
  const nodeEnv =
    options && 'nodeEnv' in options ? options.nodeEnv : process.env.NODE_ENV;
  const sameSite = resolveSameSite(options);
  return {
    httpOnly: true,
    sameSite,
    // SameSite=None은 브라우저 사양상 Secure가 필수이므로 환경과 무관하게 강제한다.
    secure:
      sameSite === 'none' ||
      nodeEnv === undefined ||
      !DEV_NODE_ENVS.has(nodeEnv),
    path: '/api',
  };
}

export function setSessionCookie(
  res: Response,
  rawToken: string,
  options?: SessionCookieEnvOptions & { expiresAt?: Date },
): void {
  const maxAge = options?.expiresAt
    ? Math.max(0, options.expiresAt.getTime() - Date.now())
    : SESSION_TTL_MS;

  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    ...baseCookieOptions(options),
    maxAge,
  });
}

export function clearSessionCookie(
  res: Response,
  options?: SessionCookieEnvOptions,
): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions(options));
}

export function extractSessionToken(request: Request): string {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  return typeof cookies?.[SESSION_COOKIE_NAME] === 'string'
    ? cookies[SESSION_COOKIE_NAME]
    : '';
}
