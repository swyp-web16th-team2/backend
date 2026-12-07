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
import type { SessionService } from '../auth/session.service.js';
import type { SpaceInvitationInfo } from './space.entity.js';
import type { SpaceRepository } from './space.repository.js';
import { SpaceService } from './space.service.js';

function createMockSpaceRepository(): {
  createSpaceWithHostAndMeeting: ReturnType<typeof vi.fn>;
  findSpaceInfoById: ReturnType<typeof vi.fn>;
} {
  return {
    createSpaceWithHostAndMeeting: vi.fn(),
    findSpaceInfoById: vi.fn(),
  };
}

function createMockSessionService(): {
  createSessionForProfile: ReturnType<typeof vi.fn>;
} {
  return {
    createSessionForProfile: vi.fn(),
  };
}

describe('SpaceService', () => {
  it('모임 공간·모임장·초기 모임·세션을 생성한다', async () => {
    const spaceRepo = createMockSpaceRepository();
    const sessionService = createMockSessionService();
    const service = new SpaceService(
      spaceRepo as unknown as SpaceRepository,
      sessionService as unknown as SessionService,
    );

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
    const spaceRepo = createMockSpaceRepository();
    const sessionService = createMockSessionService();
    const service = new SpaceService(
      spaceRepo as unknown as SpaceRepository,
      sessionService as unknown as SessionService,
    );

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
      },
    };
    spaceRepo.findSpaceInfoById.mockResolvedValue(info);

    await expect(service.getSpaceInfo('space-1')).resolves.toEqual(info);
  });

  it('없는 모임 공간이면 404 SPACE_NOT_FOUND 예외를 던진다', async () => {
    const spaceRepo = createMockSpaceRepository();
    const sessionService = createMockSessionService();
    const service = new SpaceService(
      spaceRepo as unknown as SpaceRepository,
      sessionService as unknown as SessionService,
    );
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
});
