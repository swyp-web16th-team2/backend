import {
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
} from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from './auth.entity.js';
import type { AuthenticatedRequest } from './session-auth.guard.js';

export const CurrentSession = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedSession => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.authSession) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '인증이 필요합니다.',
      );
    }
    return request.authSession;
  },
);
