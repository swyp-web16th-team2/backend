import type { CookieOptions, Response } from 'express';

export const SESSION_COOKIE_NAME = 'swyp_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const DEV_NODE_ENVS = new Set(['development', 'test']);

export interface SessionCookieEnvOptions {
  nodeEnv?: string;
}

function baseCookieOptions(options?: SessionCookieEnvOptions): CookieOptions {
  const nodeEnv =
    options && 'nodeEnv' in options ? options.nodeEnv : process.env.NODE_ENV;
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv === undefined || !DEV_NODE_ENVS.has(nodeEnv),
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
