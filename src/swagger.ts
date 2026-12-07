import { createHash, timingSafeEqual } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

const SWAGGER_PATH = 'docs';
const SWAGGER_PROTECTED_PATHS = [
  '/api/docs',
  '/api/docs-json',
  '/api/docs-yaml',
];
const SWAGGER_REALM = 'Basic realm="SWYP Swagger Docs"';

export interface SetupSwaggerOptions {
  user?: string;
  password?: string;
  nodeEnv?: string;
  allowPublic?: boolean;
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(actual: string, expected: string): boolean {
  return timingSafeEqual(sha256(actual), sha256(expected));
}

export function isValidBasicAuth(
  authorizationHeader: string | undefined,
  expectedUser: string,
  expectedPassword: string,
): boolean {
  if (typeof authorizationHeader !== 'string') {
    return false;
  }

  const match = /^Basic\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return false;
  }

  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex === -1) {
    return false;
  }

  const user = decoded.slice(0, separatorIndex);
  const password = decoded.slice(separatorIndex + 1);
  const userMatches = safeEqual(user, expectedUser);
  const passwordMatches = safeEqual(password, expectedPassword);
  return userMatches && passwordMatches;
}

type SwaggerAuthMode =
  | { kind: 'open' }
  | { kind: 'basic'; user: string; password: string }
  | { kind: 'misconfigured' };

export function resolveSwaggerAuthMode(
  options?: SetupSwaggerOptions,
): SwaggerAuthMode {
  const allowPublic =
    options && 'allowPublic' in options
      ? options.allowPublic === true
      : process.env.SWAGGER_PUBLIC?.trim().toLowerCase() === 'true';
  if (allowPublic) {
    return { kind: 'open' };
  }

  const user = options?.user ?? process.env.SWAGGER_USER ?? '';
  const password = options?.password ?? process.env.SWAGGER_PASSWORD ?? '';
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;

  if (user.length > 0 && password.length > 0) {
    return { kind: 'basic', user, password };
  }

  if (nodeEnv === 'production' || user.length > 0 || password.length > 0) {
    return { kind: 'misconfigured' };
  }

  return { kind: 'open' };
}

function createSwaggerAuthMiddleware(
  mode: Exclude<SwaggerAuthMode, { kind: 'open' }>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (mode.kind === 'misconfigured') {
      res.status(503).json({
        code: 'SWAGGER_NOT_CONFIGURED',
        message: 'Swagger 인증 정보가 설정되지 않았습니다.',
      });
      return;
    }

    if (
      !isValidBasicAuth(req.headers.authorization, mode.user, mode.password)
    ) {
      res.setHeader('WWW-Authenticate', SWAGGER_REALM);
      res.status(401).json({
        code: 'UNAUTHORIZED',
        message: '인증이 필요합니다.',
      });
      return;
    }

    next();
  };
}

export function setupSwagger(
  app: INestApplication,
  options?: SetupSwaggerOptions,
): void {
  const authMode = resolveSwaggerAuthMode(options);
  if (authMode.kind === 'misconfigured') {
    Logger.warn(
      'SWAGGER_USER 또는 SWAGGER_PASSWORD가 설정되지 않아 Swagger 접근이 차단됩니다.',
      'Swagger',
    );
  }
  if (authMode.kind !== 'open') {
    app.use(SWAGGER_PROTECTED_PATHS, createSwaggerAuthMiddleware(authMode));
  }

  const config = new DocumentBuilder()
    .setTitle('SWYP API')
    .setDescription('SWYP 웹 16기 2팀 백엔드 API 문서')
    .setVersion('0.0.1')
    .addCookieAuth(
      'swyp_session',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'swyp_session',
        description: '스페이스 참여자 세션 쿠키',
      },
      'swyp_session',
    )
    .build();

  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    () => SwaggerModule.createDocument(app, config),
    {
      useGlobalPrefix: true,
      customSiteTitle: 'SWYP API Docs',
      swaggerOptions: {
        persistAuthorization: true,
      },
    },
  );
}
