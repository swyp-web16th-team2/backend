import type { Response } from 'express';
import { vi } from 'vitest';
import { SpaceController } from './space.controller.js';
import type {
  CreatedSpaceResult,
  SpaceInvitationInfo,
} from './space.entity.js';
import type { SpaceService } from './space.service.js';

describe('SpaceController', () => {
  it('createSpace는 세션 쿠키를 설정하고 명시적 DTO만 반환한다', async () => {
    const created: CreatedSpaceResult & { internal?: string } = {
      spaceId: 'space-1',
      spaceName: '강남번개',
      internal: 'secret',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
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
      session: {
        rawToken: 'raw-token',
        expiresAt: new Date('2026-12-14T10:00:00.000Z'),
      },
    };
    const spaceService = {
      createSpace: vi.fn().mockResolvedValue(created),
      getSpaceInfo: vi.fn(),
    } as unknown as SpaceService;
    const cookieMock = vi.fn();
    const response = {
      cookie: cookieMock,
    } as unknown as Response;

    const controller = new SpaceController(spaceService);
    const result = await controller.createSpace(
      {
        spaceName: '강남번개',
        scheduledAt: '2026-12-10T10:00:00.000Z',
        expectedMembers: 4,
        host: { nickname: '윤하', pin: '1234', photoUrl: null },
      },
      response,
    );

    expect(cookieMock).toHaveBeenCalledWith(
      'swyp_session',
      'raw-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api',
      }),
    );
    expect(result).toEqual({
      spaceId: 'space-1',
      spaceName: '강남번개',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: '2026-12-10T10:00:00.000Z',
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
    expect('session' in result).toBe(false);
    expect('internal' in result).toBe(false);
  });

  it('getSpaceInfo는 초대장 및 모임 상태 DTO를 반환한다', async () => {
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
        status: 'VOTING',
      },
    };
    const spaceService = {
      createSpace: vi.fn(),
      getSpaceInfo: vi.fn().mockResolvedValue(info),
    } as unknown as SpaceService;

    const controller = new SpaceController(spaceService);
    const result = await controller.getSpaceInfo('space-1');

    expect(result).toEqual({
      spaceId: 'space-1',
      spaceName: '강남번개',
      hostNickname: '윤하',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: '2026-12-10T10:00:00.000Z',
        expectedMembers: 4,
        currentMembers: 2,
        isFull: false,
        status: 'VOTING',
      },
    });
  });
});
