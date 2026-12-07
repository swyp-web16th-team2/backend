import type { NextFunction, Request, Response } from 'express';
import { corsOrigins } from './cors.js';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set(['/api/webhooks/kakao-share']);
const MULTIPART_UPLOAD_PATHS = new Set(['/api/uploads/profile-photo']);
const BLOCKED_FORM_CONTENT_TYPES = new Set([
  'application/x-www-form-urlencoded',
  'text/plain',
]);

function normalizeRequestPath(req: Request): string {
  const raw = (req.originalUrl || req.url || '').split('?')[0] ?? '';
  if (raw.length > 1 && raw.endsWith('/')) {
    return raw.slice(0, -1).toLowerCase();
  }
  return raw.toLowerCase();
}

function extractMediaType(req: Request): string {
  const raw = req.headers['content-type'];
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isOriginAllowedForRequest(
  originHeader: string,
  hostHeader: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  const origin = originHeader.trim();
  if (!origin || origin.toLowerCase() === 'null') {
    return false;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false;
  }

  if (allowedOrigins.includes('*')) {
    return true;
  }

  if (allowedOrigins.includes(origin)) {
    return true;
  }

  // 같은 호스트에서 여는 Swagger UI 등의 same-origin 요청을 허용한다.
  if (typeof hostHeader === 'string' && hostHeader.trim().length > 0) {
    return parsedOrigin.host.toLowerCase() === hostHeader.trim().toLowerCase();
  }

  return false;
}

/**
 * HTTP 기본 보안 응답 헤더를 설정한다.
 */
export function createSecurityHeadersMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );

    const forwardedProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0]?.trim().toLowerCase()
        : '';
    if (req.secure || forwardedProto === 'https') {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=15552000; includeSubDomains',
      );
    }

    next();
  };
}

/**
 * 비웹훅 상태 변경 요청에 대해 HTML `<form>` 단순 요청(urlencoded/text/plain/타 경로 multipart)과
 * 허용되지 않은 교차 출처 Origin을 차단해 CSRF를 방어한다.
 */
export function createCsrfProtectionMiddleware(corsOriginsEnv?: string) {
  const allowedOrigins = corsOrigins(corsOriginsEnv);

  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const requestPath = normalizeRequestPath(req);
    if (CSRF_EXEMPT_PATHS.has(requestPath)) {
      next();
      return;
    }

    const mediaType = extractMediaType(req);
    const isBlockedMultipart =
      mediaType === 'multipart/form-data' &&
      !MULTIPART_UPLOAD_PATHS.has(requestPath);
    if (BLOCKED_FORM_CONTENT_TYPES.has(mediaType) || isBlockedMultipart) {
      res.status(415).json({
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: '지원하지 않는 요청 본문 형식입니다.',
      });
      return;
    }

    const rawOrigin = req.headers.origin;
    if (typeof rawOrigin === 'string') {
      const hostHeader =
        typeof req.headers.host === 'string' ? req.headers.host : undefined;
      if (!isOriginAllowedForRequest(rawOrigin, hostHeader, allowedOrigins)) {
        res.status(403).json({
          code: 'CSRF_ORIGIN_DENIED',
          message: '허용되지 않은 출처의 요청입니다.',
        });
        return;
      }
    }

    next();
  };
}
