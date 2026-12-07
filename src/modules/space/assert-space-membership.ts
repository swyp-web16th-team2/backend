import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';

export function assertSpaceMembership(
  session: AuthenticatedSession,
  roomId: string,
): void {
  if (session.profile.spaceId !== roomId) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'SPACE_ACCESS_DENIED',
      '해당 모임 공간에 속한 프로필이 아닙니다.',
    );
  }
}
