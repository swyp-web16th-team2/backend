import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from './auth.entity.js';
import { SESSION_MAX_AGE_MS } from './session-cookie.js';
import type { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { hashSessionToken } from './session-token.js';

const votingState = (status: string) => ({
  isVotingCompleted: ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'].includes(status),
  votingStartedAt: null,
  votingEndsAt: null,
  votingEndedAt: null,
  confirmedAt: null,
});

function createMockRepository(): {
  create: ReturnType<typeof vi.fn>;
  findByTokenHash: ReturnType<typeof vi.fn>;
  touchSession: ReturnType<typeof vi.fn>;
  deleteById: ReturnType<typeof vi.fn>;
  deleteByTokenHash: ReturnType<typeof vi.fn>;
} {
  return {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    touchSession: vi.fn(),
    deleteById: vi.fn(),
    deleteByTokenHash: vi.fn(),
  };
}

function makeSession(
  overrides?: Partial<AuthenticatedSession>,
): AuthenticatedSession {
  return {
    sessionId: 'session-1',
    createdAt: new Date(Date.now() - 60_000),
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
      createdAt: new Date('2026-12-07T06:00:00.000Z'),
      sharedAt: new Date('2026-12-07T06:00:00.000Z'),
      votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
      ...votingState('COLLECTING'),
      myInput: {
        startingPointCompleted: false,
        tasteCompleted: false,
        placeProposalCompleted: false,
      },
      myVoteCompleted: false,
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

  it('절대 최대 수명(SESSION_MAX_AGE_MS)에 도달한 세션은 삭제하고 401 UNAUTHENTICATED 예외를 던진다', async () => {
    const repo = createMockRepository();
    const createdAt = new Date(Date.now() - SESSION_MAX_AGE_MS - 1_000);
    repo.findByTokenHash.mockResolvedValue(
      makeSession({
        sessionId: 'expired-absolute-1',
        createdAt,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    );
    repo.deleteById.mockResolvedValue(undefined);
    const service = new SessionService(repo as unknown as SessionRepository);

    const err = await service
      .authenticateAndTouch('old-token')
      .catch((e: unknown) => e);

    expect(repo.deleteById).toHaveBeenCalledWith('expired-absolute-1');
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
  });

  it('슬라이딩 갱신 만료 시각은 생성 시각 기준 절대 최대 수명(SESSION_MAX_AGE_MS)을 넘지 않는다', async () => {
    const repo = createMockRepository();
    const now = Date.now();
    const createdAt = new Date(now - (SESSION_MAX_AGE_MS - 60_000));
    repo.findByTokenHash.mockResolvedValue(
      makeSession({
        createdAt,
        expiresAt: new Date(now + 10_000),
      }),
    );
    repo.touchSession.mockResolvedValue(true);
    const service = new SessionService(repo as unknown as SessionRepository);

    const result = await service.authenticateAndTouch('near-cap-token');

    expect(result.expiresAt.getTime()).toBe(
      createdAt.getTime() + SESSION_MAX_AGE_MS,
    );
  });

  it('revokeByRawToken은 토큰 해시로 세션을 삭제하고 빈 문자열이면 무시한다', async () => {
    const repo = createMockRepository();
    repo.deleteByTokenHash.mockResolvedValue(undefined);
    const service = new SessionService(repo as unknown as SessionRepository);

    await service.revokeByRawToken('');
    expect(repo.deleteByTokenHash).not.toHaveBeenCalled();

    await service.revokeByRawToken('raw-logout-token');
    expect(repo.deleteByTokenHash).toHaveBeenCalledWith(
      hashSessionToken('raw-logout-token'),
    );
  });

  it('resolveProfileId는 유효한 세션이면 profile.id를 반환하고, 없거나 만료되면 null을 반환한다', async () => {
    const repo = createMockRepository();
    const service = new SessionService(repo as unknown as SessionRepository);

    expect(await service.resolveProfileId('')).toBeNull();
    expect(repo.findByTokenHash).not.toHaveBeenCalled();

    repo.findByTokenHash.mockResolvedValueOnce(null);
    expect(await service.resolveProfileId('unknown-token')).toBeNull();

    repo.findByTokenHash.mockResolvedValueOnce(
      makeSession({ expiresAt: new Date(Date.now() - 1_000) }),
    );
    expect(await service.resolveProfileId('expired-token')).toBeNull();
    expect(repo.deleteById).not.toHaveBeenCalled();
    expect(repo.touchSession).not.toHaveBeenCalled();

    repo.findByTokenHash.mockResolvedValueOnce(makeSession());
    expect(await service.resolveProfileId('valid-token')).toBe('profile-1');
    expect(repo.touchSession).not.toHaveBeenCalled();
  });
});
