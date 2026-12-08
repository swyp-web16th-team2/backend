import { HttpStatus } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AppException } from '../../common/exceptions/app.exception.js';
import { corsOrigins } from '../../cors.js';

export const SESSION_COOKIE_NAME = 'swyp_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const DEV_NODE_ENVS = new Set(['development', 'test']);
const ALLOWED_SAME_SITES = new Set(['lax', 'strict', 'none']);
const LOCALHOST_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export type SessionCookieSameSite = 'lax' | 'strict' | 'none';

export interface SessionCookieEnvOptions {
  nodeEnv?: string;
  sameSite?: string;
  origin?: string;
  corsOriginsEnv?: string;
}

function normalizeHttpOrigin(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isAllowedLocalhostOrigin(
  requestOrigin: string | undefined,
  corsOriginsEnv?: string,
): boolean {
  if (typeof requestOrigin !== 'string') {
    return false;
  }
  const normalized = normalizeHttpOrigin(requestOrigin);
  if (!normalized) {
    return false;
  }
  const hostname = new URL(normalized).hostname.toLowerCase();
  if (!LOCALHOST_DEV_HOSTNAMES.has(hostname)) {
    return false;
  }
  // CORS_ORIGINS에서 localhost를 제거하면 운영 전환 시 로컬 예외도 함께 비활성화된다.
  return corsOrigins(corsOriginsEnv).some(
    (entry) => normalizeHttpOrigin(entry) === normalized,
  );
}

export function extractOriginHeader(
  request: { headers?: { origin?: unknown } } | undefined,
): string | undefined {
  const origin = request?.headers?.origin;
  return typeof origin === 'string' ? origin : undefined;
}

function resolveSameSite(
  options?: SessionCookieEnvOptions,
): SessionCookieSameSite {
  const raw =
    options && 'sameSite' in options
      ? options.sameSite
      : process.env.SESSION_COOKIE_SAME_SITE;
  const normalized = raw?.trim().toLowerCase() ?? '';
  let configured: SessionCookieSameSite;
  if (normalized.length === 0) {
    configured = 'lax';
  } else if (ALLOWED_SAME_SITES.has(normalized)) {
    configured = normalized as SessionCookieSameSite;
  } else {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'SESSION_COOKIE_CONFIG_INVALID',
      '세션 쿠키 설정이 올바르지 않습니다.',
    );
  }

  // SameSite=Lax 운영 정책을 유지하되, 허용된 localhost 개발 Origin(Chrome 직접 호출)에만 SameSite=None을 발급한다.
  if (
    configured === 'lax' &&
    isAllowedLocalhostOrigin(options?.origin, options?.corsOriginsEnv)
  ) {
    return 'none';
  }
  return configured;
}

function baseCookieOptions(
  res: Response,
  options?: SessionCookieEnvOptions,
): CookieOptions {
  const nodeEnv =
    options && 'nodeEnv' in options ? options.nodeEnv : process.env.NODE_ENV;
  const origin =
    options && 'origin' in options
      ? options.origin
      : extractOriginHeader(res.req);
  const sameSite = resolveSameSite({ ...options, origin });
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
    ...baseCookieOptions(res, options),
    maxAge,
  });
}

export function clearSessionCookie(
  res: Response,
  options?: SessionCookieEnvOptions,
): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions(res, options));
}

export function extractSessionToken(request: Request): string {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  return typeof cookies?.[SESSION_COOKIE_NAME] === 'string'
    ? cookies[SESSION_COOKIE_NAME]
    : '';
}
