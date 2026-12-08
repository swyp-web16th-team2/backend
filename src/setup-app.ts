import { type INestApplication, RequestMethod } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { CorsIoAdapter } from './cors-io.adapter.js';
import { setupCors } from './cors.js';
import {
  createCsrfProtectionMiddleware,
  createSecurityHeadersMiddleware,
} from './security.js';
import { setupSwagger, type SetupSwaggerOptions } from './swagger.js';

const DEFAULT_TRUST_PROXY = 'loopback, linklocal, uniquelocal';

export interface SetupAppOptions {
  corsOriginsEnv?: string;
  trustProxyEnv?: string;
  swagger?: SetupSwaggerOptions;
}

export function resolveTrustProxy(
  trustProxyEnv = process.env.TRUST_PROXY,
): boolean | number | string {
  const trimmed = trustProxyEnv?.trim() ?? '';
  if (trimmed.length === 0) {
    return DEFAULT_TRUST_PROXY;
  }
  if (trimmed === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed === 'true') {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

export function setupTrustProxy(
  app: INestApplication,
  trustProxyEnv?: string,
): void {
  const instance = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, val: unknown) => unknown;
  };
  if (typeof instance.set === 'function') {
    instance.set('trust proxy', resolveTrustProxy(trustProxyEnv));
  }
}

export function setupApp(
  app: INestApplication,
  options?: SetupAppOptions,
): void {
  const httpInstance = app.getHttpAdapter().getInstance() as {
    disable?: (setting: string) => unknown;
  };
  if (typeof httpInstance.disable === 'function') {
    httpInstance.disable('x-powered-by');
  }
  setupTrustProxy(app, options?.trustProxyEnv);
  app.use(createSecurityHeadersMiddleware());
  app.use(cookieParser());
  setupCors(app, options?.corsOriginsEnv);
  app.use(createCsrfProtectionMiddleware(options?.corsOriginsEnv));
  app.useWebSocketAdapter(new CorsIoAdapter(app, options?.corsOriginsEnv));
  app.setGlobalPrefix('api', {
    exclude: [
      { path: '/', method: RequestMethod.GET },
      { path: 'health', method: RequestMethod.GET },
    ],
  });
  setupSwagger(app, options?.swagger);
  app.useGlobalFilters(new HttpExceptionFilter());
}
