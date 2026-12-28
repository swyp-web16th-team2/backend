import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  AuthenticatedSession,
  CreatedSession,
  SessionProfile,
} from './auth.entity.js';
import { SESSION_MAX_AGE_MS, SESSION_TTL_MS } from './session-cookie.js';
import { SessionRepository } from './session.repository.js';
import { generateSessionToken, hashSessionToken } from './session-token.js';

function isSessionExpired(
  session: { createdAt: Date; expiresAt: Date },
  now: Date,
): boolean {
  const absoluteExpiresAtMs = session.createdAt.getTime() + SESSION_MAX_AGE_MS;
  return (
    session.expiresAt.getTime() <= now.getTime() ||
    now.getTime() >= absoluteExpiresAtMs
  );
}

@Injectable()
export class SessionService {
  constructor(private readonly sessionRepository: SessionRepository) {}

  async createSessionForProfile(profileId: string): Promise<CreatedSession> {
    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.sessionRepository.create({
      profileId,
      tokenHash,
      expiresAt,
    });

    return { rawToken, expiresAt };
  }

  /** 세션 만료를 연장하지 않고 유효한 세션의 프로필만 조회한다. */
  async resolveProfile(rawToken: string): Promise<SessionProfile | null> {
    if (!rawToken) {
      return null;
    }

    const session = await this.sessionRepository.findByTokenHash(
      hashSessionToken(rawToken),
    );
    if (!session || isSessionExpired(session, new Date())) {
      return null;
    }

    return session.profile;
  }

  async resolveProfileId(rawToken: string): Promise<string | null> {
    return (await this.resolveProfile(rawToken))?.id ?? null;
  }

  async authenticateAndTouch(rawToken: string): Promise<AuthenticatedSession> {
    if (!rawToken) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '인증이 필요합니다.',
      );
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await this.sessionRepository.findByTokenHash(tokenHash);
    if (!session) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '세션이 만료되었거나 유효하지 않습니다.',
      );
    }

    const now = new Date();
    const absoluteExpiresAtMs =
      session.createdAt.getTime() + SESSION_MAX_AGE_MS;
    if (isSessionExpired(session, now)) {
      await this.sessionRepository.deleteById(session.sessionId);
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '세션이 만료되었거나 유효하지 않습니다.',
      );
    }

    const nextExpiresAt = new Date(
      Math.min(now.getTime() + SESSION_TTL_MS, absoluteExpiresAtMs),
    );
    const touched = await this.sessionRepository.touchSession(
      session.sessionId,
      now,
      nextExpiresAt,
    );
    if (!touched) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '세션이 만료되었거나 유효하지 않습니다.',
      );
    }

    return {
      sessionId: session.sessionId,
      createdAt: session.createdAt,
      expiresAt: nextExpiresAt,
      profile: session.profile,
      space: session.space,
      latestMeeting: session.latestMeeting,
    };
  }

  async revokeByRawToken(rawToken: string): Promise<void> {
    if (!rawToken) {
      return;
    }
    await this.sessionRepository.deleteByTokenHash(hashSessionToken(rawToken));
  }
}
