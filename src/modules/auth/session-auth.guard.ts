import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from './auth.entity.js';
import {
  clearSessionCookie,
  extractOriginHeader,
  extractSessionToken,
  setSessionCookie,
} from './session-cookie.js';
import { SessionService } from './session.service.js';

export interface AuthenticatedRequest extends Request {
  authSession?: AuthenticatedSession;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly sessionService: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const rawToken = extractSessionToken(request);
    const origin = extractOriginHeader(request);

    if (!rawToken) {
      clearSessionCookie(response, { origin });
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '인증이 필요합니다.',
      );
    }

    try {
      const session = await this.sessionService.authenticateAndTouch(rawToken);
      request.authSession = session;
      setSessionCookie(response, rawToken, {
        expiresAt: session.expiresAt,
        origin,
      });
      return true;
    } catch (error) {
      if (
        error instanceof AppException &&
        error.getStatus() === HttpStatus.UNAUTHORIZED
      ) {
        clearSessionCookie(response, { origin });
      }
      throw error;
    }
  }
}
