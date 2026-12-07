import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from './auth.entity.js';
import type { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { hashSessionToken } from './session-token.js';

function createMockRepository(): {
  create: ReturnType<typeof vi.fn>;
  findByTokenHash: ReturnType<typeof vi.fn>;
  touchSession: ReturnType<typeof vi.fn>;
  deleteById: ReturnType<typeof vi.fn>;
} {
  return {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    touchSession: vi.fn(),
    deleteById: vi.fn(),
  };
}

function makeSession(
  overrides?: Partial<AuthenticatedSession>,
): AuthenticatedSession {
  return {
    sessionId: 'session-1',
    expiresAt: new Date(Date.now() + 60_000),
    profile: {
      id: 'profile-1',
      spaceId: 'space-1',
      nickname: '모임장',
      photoUrl: null,
      isHost: true,
      joinedAt: new Date('2026-12-07T00:00:00.000Z'),
    },
    space: {
      id: 'space-1',
      name: '강남번개',
    },
    latestMeeting: {
      id: 'meeting-1',
      name: '강남번개',
      scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
      expectedMembers: 4,
      currentMembers: 1,
      status: 'COLLECTING',
      myInput: {
        startingPointCompleted: false,
        tasteCompleted: false,
        placeProposalCompleted: false,
      },
    },
    ...overrides,
  };
}

describe('SessionService', () => {
  it('프로필용 세션을 생성할 때 토큰 해시만 저장하고 원문 토큰을 반환한다', async () => {
    const repo = createMockRepository();
    repo.create.mockResolvedValue(undefined);
    const service = new SessionService(repo as unknown as SessionRepository);

    const created = await service.createSessionForProfile('profile-1');

    expect(created.rawToken.length).toBeGreaterThanOrEqual(43);
    expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(repo.create).toHaveBeenCalledWith({
      profileId: 'profile-1',
      tokenHash: hashSessionToken(created.rawToken),
      expiresAt: created.expiresAt,
    });
  });

  it('유효한 토큰으로 인증하면 lastSeenAt과 만료 시각을 갱신하고 세션을 반환한다', async () => {
    const repo = createMockRepository();
    const session = makeSession();
    repo.findByTokenHash.mockResolvedValue(session);
    repo.touchSession.mockResolvedValue(true);
    const service = new SessionService(repo as unknown as SessionRepository);

    const result = await service.authenticateAndTouch('raw-token-value');

    expect(repo.findByTokenHash).toHaveBeenCalledWith(
      hashSessionToken('raw-token-value'),
    );
    expect(repo.touchSession).toHaveBeenCalledTimes(1);
    expect(result.profile.id).toBe('profile-1');
    expect(result.expiresAt.getTime()).toBeGreaterThan(
      session.expiresAt.getTime(),
    );
  });

  it('토큰이 없으면 401 UNAUTHENTICATED 예외를 던진다', async () => {
    const repo = createMockRepository();
    const service = new SessionService(repo as unknown as SessionRepository);

    const err = await service.authenticateAndTouch('').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect((err as AppException).getResponse()).toEqual({
      code: 'UNAUTHENTICATED',
      message: '인증이 필요합니다.',
    });
  });

  it('만료된 세션이면 세션을 지우고 401 UNAUTHENTICATED 예외를 던진다', async () => {
    const repo = createMockRepository();
    const expired = makeSession({
      sessionId: 'expired-1',
      expiresAt: new Date(Date.now() - 1000),
    });
    repo.findByTokenHash.mockResolvedValue(expired);
    repo.deleteById.mockResolvedValue(undefined);
    const service = new SessionService(repo as unknown as SessionRepository);

    const err = await service
      .authenticateAndTouch('expired-token')
      .catch((e: unknown) => e);

    expect(repo.deleteById).toHaveBeenCalledWith('expired-1');
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
  });

  it('조회 직후 touchSession 대상이 사라졌거나 만료(false)면 401 UNAUTHENTICATED 예외를 던진다', async () => {
    const repo = createMockRepository();
    repo.findByTokenHash.mockResolvedValue(makeSession());
    repo.touchSession.mockResolvedValue(false);
    const service = new SessionService(repo as unknown as SessionRepository);

    const err = await service
      .authenticateAndTouch('race-deleted-token')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect((err as AppException).getResponse()).toEqual({
      code: 'UNAUTHENTICATED',
      message: '세션이 만료되었거나 유효하지 않습니다.',
    });
  });
});
