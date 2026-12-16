import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';

vi.mock('@nestjs-cls/transactional', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@nestjs-cls/transactional')>();
  return {
    ...actual,
    Transactional:
      () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
        descriptor,
  };
});

import { AppException } from '../../common/exceptions/app.exception.js';
import type { PinAttemptLimiter } from '../auth/pin-attempt.limiter.js';
import { hashPin } from '../auth/pin-hash.js';
import type { SessionService } from '../auth/session.service.js';
import type {
  MemberAuthLookupResult,
  SpaceInvitationInfo,
  SpaceProfilesResult,
} from './space.entity.js';
import type { SpaceRepository } from './space.repository.js';
import { SpaceService } from './space.service.js';

const votingState = (status: string) => ({
  isVotingCompleted: ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'].includes(status),
  votingStartedAt: null,
  votingEndsAt: null,
  votingEndedAt: null,
  confirmedAt: null,
});

function createMockSpaceRepository(): {
  createSpaceWithHostAndMeeting: ReturnType<typeof vi.fn>;
  findSpaceInfoById: ReturnType<typeof vi.fn>;
  findProfilesBySpaceId: ReturnType<typeof vi.fn>;
  lockSpaceAndJoinMember: ReturnType<typeof vi.fn>;
  findMemberAuthById: ReturnType<typeof vi.fn>;
} {
  return {
    createSpaceWithHostAndMeeting: vi.fn(),
    findSpaceInfoById: vi.fn(),
    findProfilesBySpaceId: vi.fn(),
    lockSpaceAndJoinMember: vi.fn(),
    findMemberAuthById: vi.fn(),
  };
}

function createMockSessionService(): {
  createSessionForProfile: ReturnType<typeof vi.fn>;
  revokeByRawToken: ReturnType<typeof vi.fn>;
} {
  return {
    createSessionForProfile: vi.fn(),
    revokeByRawToken: vi.fn(),
  };
}

function createMockPinAttemptLimiter(): {
  consumeAttempt: ReturnType<typeof vi.fn>;
  clearFailures: ReturnType<typeof vi.fn>;
} {
  return {
    consumeAttempt: vi.fn().mockResolvedValue(undefined),
    clearFailures: vi.fn().mockResolvedValue(undefined),
  };
}

function makeSpaceService() {
  const spaceRepo = createMockSpaceRepository();
  const sessionService = createMockSessionService();
  const pinAttemptLimiter = createMockPinAttemptLimiter();
  const service = new SpaceService(
    spaceRepo as unknown as SpaceRepository,
    sessionService as unknown as SessionService,
    pinAttemptLimiter as unknown as PinAttemptLimiter,
  );
  return {
    spaceRepo,
    sessionService,
    pinAttemptLimiter,
    service,
  };
}

describe('SpaceService', () => {
  it('모임 공간·모임장·초기 모임·세션을 생성한다', async () => {
    const { spaceRepo, sessionService, service } = makeSpaceService();

    const scheduledAt = new Date('2026-12-10T10:00:00.000Z');
    spaceRepo.createSpaceWithHostAndMeeting.mockResolvedValue({
      spaceId: 'space-1',
      spaceName: '강남번개',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt,
        expectedMembers: 4,
        currentMembers: 1,
        status: 'COLLECTING',
        ...votingState('COLLECTING'),
      },
      profile: {
        id: 'profile-1',
        nickname: '윤하',
        photoUrl: null,
        isHost: true,
      },
    });
    const expiresAt = new Date('2026-12-14T10:00:00.000Z');
    sessionService.createSessionForProfile.mockResolvedValue({
      rawToken: 'raw-session-token',
      expiresAt,
    });

    const result = await service.createSpace({
      spaceName: '강남번개',
      scheduledAt,
      expectedMembers: 4,
      host: {
        nickname: '윤하',
        pin: '1234',
        photoUrl: null,
      },
    });

    expect(spaceRepo.createSpaceWithHostAndMeeting).toHaveBeenCalledTimes(1);
    const repoArg = spaceRepo.createSpaceWithHostAndMeeting.mock
      .calls[0]?.[0] as {
      host: { pinHash: string };
    };
    expect(repoArg.host.pinHash).toMatch(/^scrypt\$/);
    expect(sessionService.createSessionForProfile).toHaveBeenCalledWith(
      'profile-1',
    );
    expect(result.session).toEqual({
      rawToken: 'raw-session-token',
      expiresAt,
    });
    expect(result.profile.isHost).toBe(true);
  });

  it('초대장 정보를 조회해 반환한다', async () => {
    const { spaceRepo, service } = makeSpaceService();

    const info: SpaceInvitationInfo = {
      spaceId: 'space-1',
      spaceName: '강남번개',
      hostNickname: '윤하',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 2,
        isFull: false,
        status: 'COLLECTING',
        createdAt: new Date('2026-12-07T06:00:00.000Z'),
        sharedAt: new Date('2026-12-07T06:00:00.000Z'),
        votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
        ...votingState('COLLECTING'),
      },
    };
    spaceRepo.findSpaceInfoById.mockResolvedValue(info);

    await expect(service.getSpaceInfo('space-1')).resolves.toEqual(info);
  });

  it('없는 모임 공간이면 404 SPACE_NOT_FOUND 예외를 던진다', async () => {
    const { spaceRepo, service } = makeSpaceService();
    spaceRepo.findSpaceInfoById.mockResolvedValue(null);

    const err = await service
      .getSpaceInfo('missing-space')
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toEqual({
      code: 'SPACE_NOT_FOUND',
      message: '존재하지 않는 모임 공간입니다.',
    });
  });

  it('listProfiles는 공간 내 프로필 목록을 반환하고, 공간이 없으면 404를 던진다', async () => {
    const { spaceRepo, service } = makeSpaceService();
    const expected: SpaceProfilesResult = {
      spaceId: 'space-1',
      profiles: [
        {
          id: 'p-1',
          nickname: '윤하',
          photoUrl: null,
          isHost: true,
          joinedAt: new Date('2026-12-07T00:00:00.000Z'),
        },
      ],
    };
    spaceRepo.findProfilesBySpaceId.mockResolvedValueOnce(expected);
    await expect(service.listProfiles('space-1')).resolves.toEqual(expected);

    spaceRepo.findProfilesBySpaceId.mockResolvedValueOnce(null);
    const err = await service.listProfiles('missing').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
  });

  it('joinSpace는 새 모임원을 참가시키고 기존 세션 폐기 후 새 세션을 발급한다', async () => {
    const { spaceRepo, sessionService, service } = makeSpaceService();
    spaceRepo.lockSpaceAndJoinMember.mockResolvedValue({
      spaceId: 'space-1',
      spaceName: '강남번개',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 2,
        status: 'VOTING',
        ...votingState('VOTING'),
      },
      profile: {
        id: 'profile-2',
        nickname: '수현',
        photoUrl: null,
        isHost: false,
      },
    });
    const expiresAt = new Date('2026-12-14T10:00:00.000Z');
    sessionService.createSessionForProfile.mockResolvedValue({
      rawToken: 'joined-token',
      expiresAt,
    });

    const res = await service.joinSpace({
      roomId: 'space-1',
      nickname: '수현',
      pin: '5678',
      photoUrl: null,
      previousSessionToken: 'old-token',
    });

    expect(spaceRepo.lockSpaceAndJoinMember).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId: 'space-1',
        nickname: '수현',
        pinHash: expect.stringMatching(/^scrypt\$/),
      }),
    );
    expect(sessionService.revokeByRawToken).toHaveBeenCalledWith('old-token');
    expect(sessionService.createSessionForProfile).toHaveBeenCalledWith(
      'profile-2',
    );
    expect(res.session.rawToken).toBe('joined-token');
  });

  it('loginToSpace는 PIN 검증 성공 시 실패 카운터를 비우고 세션을 발급한다', async () => {
    const { spaceRepo, sessionService, pinAttemptLimiter, service } =
      makeSpaceService();
    const pinHash = await hashPin('4321');
    const lookup: MemberAuthLookupResult = {
      spaceFound: true,
      member: {
        id: 'profile-2',
        spaceId: 'space-1',
        spaceName: '강남번개',
        nickname: '수현',
        photoUrl: null,
        pinHash,
        isHost: false,
        meeting: {
          id: 'meeting-1',
          name: '강남번개',
          scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
          expectedMembers: 4,
          currentMembers: 8,
          status: 'CONFIRMED',
          createdAt: new Date('2026-12-07T06:00:00.000Z'),
          sharedAt: new Date('2026-12-07T06:00:00.000Z'),
          votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
          ...votingState('CONFIRMED'),
          myInput: {
            startingPointCompleted: true,
            tasteCompleted: true,
            placeProposalCompleted: true,
          },
          myVoteCompleted: true,
        },
      },
    };
    spaceRepo.findMemberAuthById.mockResolvedValue(lookup);
    sessionService.createSessionForProfile.mockResolvedValue({
      rawToken: 'rejoin-token',
      expiresAt: new Date('2026-12-14T10:00:00.000Z'),
    });

    const result = await service.loginToSpace({
      roomId: 'space-1',
      profileId: 'profile-2',
      pin: '4321',
      previousSessionToken: 'old-token',
    });

    expect(pinAttemptLimiter.consumeAttempt).toHaveBeenCalledWith(
      'space-1',
      'profile-2',
    );
    expect(pinAttemptLimiter.clearFailures).toHaveBeenCalledWith(
      'space-1',
      'profile-2',
    );
    expect(sessionService.revokeByRawToken).toHaveBeenCalledWith('old-token');
    expect(result.session.rawToken).toBe('rejoin-token');
    expect(result.meeting.myInput).toEqual({
      startingPointCompleted: true,
      tasteCompleted: true,
      placeProposalCompleted: true,
    });
    expect(result.meeting.myVoteCompleted).toBe(true);
  });

  it('loginToSpace는 PIN이 틀리거나 프로필이 없으면 clearFailures 없이 401 INVALID_PIN을 던진다', async () => {
    const { spaceRepo, pinAttemptLimiter, service } = makeSpaceService();
    const pinHash = await hashPin('4321');
    spaceRepo.findMemberAuthById.mockResolvedValueOnce({
      spaceFound: true,
      member: {
        id: 'profile-2',
        spaceId: 'space-1',
        spaceName: '강남번개',
        nickname: '수현',
        photoUrl: null,
        pinHash,
        isHost: false,
        meeting: {
          id: 'meeting-1',
          name: '강남번개',
          scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
          expectedMembers: 4,
          currentMembers: 2,
          status: 'COLLECTING',
          ...votingState('COLLECTING'),
          myInput: {
            startingPointCompleted: false,
            tasteCompleted: false,
            placeProposalCompleted: false,
          },
          myVoteCompleted: false,
        },
      },
    });

    const wrongErr = await service
      .loginToSpace({
        roomId: 'space-1',
        profileId: 'profile-2',
        pin: '0000',
      })
      .catch((e: unknown) => e);
    expect(wrongErr).toBeInstanceOf(AppException);
    expect((wrongErr as AppException).getStatus()).toBe(
      HttpStatus.UNAUTHORIZED,
    );
    expect((wrongErr as AppException).getResponse()).toEqual({
      code: 'INVALID_PIN',
      message: '프로필 또는 PIN이 올바르지 않습니다.',
    });
    expect(pinAttemptLimiter.consumeAttempt).toHaveBeenCalledWith(
      'space-1',
      'profile-2',
    );
    expect(pinAttemptLimiter.clearFailures).not.toHaveBeenCalled();

    spaceRepo.findMemberAuthById.mockResolvedValueOnce({
      spaceFound: true,
      member: null,
    });
    const missingProfileErr = await service
      .loginToSpace({
        roomId: 'space-1',
        profileId: 'unknown-profile',
        pin: '0000',
      })
      .catch((e: unknown) => e);
    expect(missingProfileErr).toBeInstanceOf(AppException);
    expect((missingProfileErr as AppException).getResponse()).toEqual({
      code: 'INVALID_PIN',
      message: '프로필 또는 PIN이 올바르지 않습니다.',
    });
  });
});
