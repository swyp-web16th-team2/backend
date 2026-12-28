import type { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { IncomingMessage } from 'node:http';
import type { Server, ServerOptions } from 'socket.io';
import { corsOrigins } from './cors.js';

const CONNECTION_STATE_RECOVERY_MS = 120_000;

export function isSocketOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  // Express cors와 동일하게 Origin 헤더가 없는 비브라우저 클라이언트는 허용한다.
  if (!origin) {
    return true;
  }
  if (allowedOrigins.includes('*')) {
    return true;
  }
  return allowedOrigins.includes(origin);
}

/**
 * HTTP CORS 설정(`CORS_ORIGINS`)을 Socket.IO 폴링 및 WebSocket 단독 업그레이드(`allowRequest`)에도
 * 동일하게 적용하는 어댑터.
 */
export class CorsIoAdapter extends IoAdapter {
  private readonly allowedOrigins: string[];

  constructor(app: INestApplication, corsOriginsEnv?: string) {
    super(app);
    this.allowedOrigins = corsOrigins(corsOriginsEnv);
  }

  override createIOServer(
    port: number | undefined,
    options?: ServerOptions,
  ): Server {
    const hasWildcardOrigin = this.allowedOrigins.includes('*');
    const serverOptions: Partial<ServerOptions> = {
      // 게이트웨이 옵션으로 끌 수 있게 기본값을 먼저 둔다.
      connectionStateRecovery: {
        maxDisconnectionDuration: CONNECTION_STATE_RECOVERY_MS,
      },
      ...options,
      cors: {
        origin: hasWildcardOrigin ? true : this.allowedOrigins,
        credentials: !hasWildcardOrigin,
      },
      // `transports: ['websocket']` 직결 시 HTTP CORS 헤더 대신 업그레이드 요청의 Origin을 직접 검증한다.
      allowRequest: (req: IncomingMessage, callback) => {
        const origin =
          typeof req.headers.origin === 'string'
            ? req.headers.origin
            : undefined;
        if (!isSocketOriginAllowed(origin, this.allowedOrigins)) {
          callback('Origin not allowed by CORS', false);
          return;
        }
        callback(null, true);
      },
    };

    return super.createIOServer(
      port as number,
      serverOptions as ServerOptions,
    ) as Server;
  }
}
