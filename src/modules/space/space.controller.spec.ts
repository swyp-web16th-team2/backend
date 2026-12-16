import type { Request, Response } from 'express';
import { vi } from 'vitest';
import { SpaceController } from './space.controller.js';
import type {
  CreatedSpaceResult,
  LoginSpaceResult,
  SpaceInvitationInfo,
  SpaceProfilesResult,
} from './space.entity.js';
import type { SpaceService } from './space.service.js';

const votingState = (status: string) => ({
  isVotingCompleted: ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'].includes(status),
  votingStartedAt: null,
  votingEndsAt: null,
  votingEndedAt: null,
  confirmedAt: null,
});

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
        createdAt: new Date('2026-12-07T06:00:00.000Z'),
        sharedAt: new Date('2026-12-07T06:00:00.000Z'),
        votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
        ...votingState('COLLECTING'),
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
      'moit_session',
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
        createdAt: '2026-12-07T06:00:00.000Z',
        sharedAt: '2026-12-07T06:00:00.000Z',
        votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        ...votingState('COLLECTING'),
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
        createdAt: new Date('2026-12-07T06:00:00.000Z'),
        sharedAt: new Date('2026-12-07T06:00:00.000Z'),
        votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
        ...votingState('VOTING'),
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
        createdAt: '2026-12-07T06:00:00.000Z',
        sharedAt: '2026-12-07T06:00:00.000Z',
        votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        ...votingState('VOTING'),
      },
    });
  });

  it('listProfiles는 pinHash 없이 프로필 목록 DTO만 반환한다', async () => {
    const profilesResult: SpaceProfilesResult & { internal?: string } = {
      spaceId: 'space-1',
      internal: 'secret',
      profiles: [
        {
          id: 'p-1',
          nickname: '윤하',
          photoUrl: null,
          isHost: true,
          joinedAt: new Date('2026-12-07T00:00:00.000Z'),
          pinHash: 'must-not-leak',
        } as SpaceProfilesResult['profiles'][number] & { pinHash: string },
      ],
    };
    const spaceService = {
      listProfiles: vi.fn().mockResolvedValue(profilesResult),
    } as unknown as SpaceService;

    const controller = new SpaceController(spaceService);
    const res = await controller.listProfiles('space-1');

    expect(res).toEqual({
      spaceId: 'space-1',
      profiles: [
        {
          id: 'p-1',
          nickname: '윤하',
          photoUrl: null,
          isHost: true,
          joinedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
    });
    expect(JSON.stringify(res)).not.toContain('pinHash');
    expect('internal' in res).toBe(false);
  });

  it('joinSpace와 loginToSpace는 세션 쿠키를 발급하고 session 토큰 없이 DTO를 반환한다', async () => {
    const authResult: CreatedSpaceResult = {
      spaceId: 'space-1',
      spaceName: '강남번개',
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: new Date('2026-12-10T10:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 2,
        status: 'COLLECTING',
        createdAt: new Date('2026-12-07T06:00:00.000Z'),
        sharedAt: new Date('2026-12-07T06:00:00.000Z'),
        votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
        ...votingState('COLLECTING'),
      },
      profile: {
        id: 'profile-2',
        nickname: '수현',
        photoUrl: null,
        isHost: false,
      },
      session: {
        rawToken: 'new-session-token',
        expiresAt: new Date('2026-12-14T10:00:00.000Z'),
      },
    };
    const loginResult: LoginSpaceResult = {
      ...authResult,
      meeting: {
        ...authResult.meeting,
        myInput: {
          startingPointCompleted: true,
          tasteCompleted: false,
          placeProposalCompleted: true,
        },
        myVoteCompleted: true,
      },
    };
    const joinSpace = vi.fn().mockResolvedValue(authResult);
    const loginToSpace = vi.fn().mockResolvedValue(loginResult);
    const cookieMock = vi.fn();
    const controller = new SpaceController({
      joinSpace,
      loginToSpace,
    } as unknown as SpaceService);
    const req = {
      cookies: { moit_session: 'old-cookie' },
    } as unknown as Request;
    const res = { cookie: cookieMock } as unknown as Response;

    const joined = await controller.joinSpace(
      'space-1',
      { nickname: '수현', pin: '1234', photoUrl: null },
      req,
      res,
    );
    expect(joinSpace).toHaveBeenCalledWith({
      roomId: 'space-1',
      nickname: '수현',
      pin: '1234',
      photoUrl: null,
      previousSessionToken: 'old-cookie',
    });
    expect('session' in joined).toBe(false);
    expect(joined.profile.isHost).toBe(false);

    const loggedIn = await controller.loginToSpace(
      'space-1',
      { profileId: 'profile-2', pin: '1234' },
      req,
      res,
    );
    expect(loginToSpace).toHaveBeenCalledWith({
      roomId: 'space-1',
      profileId: 'profile-2',
      pin: '1234',
      previousSessionToken: 'old-cookie',
    });
    expect('session' in loggedIn).toBe(false);
    expect(loggedIn.meeting.myInput).toEqual({
      startingPointCompleted: true,
      tasteCompleted: false,
      placeProposalCompleted: true,
    });
    expect(loggedIn.meeting.myVoteCompleted).toBe(true);
    expect(cookieMock).toHaveBeenCalledTimes(2);
  });
});
