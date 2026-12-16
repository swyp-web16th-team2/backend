import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedSession } from './auth.entity.js';
import type { MeProfileService } from './me-profile.service.js';
import { MeController } from './me.controller.js';

const votingState = (status: string) => ({
  isVotingCompleted: ['VOTE_CLOSED', 'CONFIRMED', 'ENDED'].includes(status),
  votingStartedAt: null,
  votingEndsAt: null,
  votingEndedAt: null,
  confirmedAt: null,
});

function createSession(): AuthenticatedSession & { extraInternal?: string } {
  return {
    sessionId: 'session-secret',
    createdAt: new Date('2026-12-07T00:00:00.000Z'),
    expiresAt: new Date('2026-12-14T00:00:00.000Z'),
    extraInternal: 'must-not-leak',
    profile: {
      id: 'profile-1',
      spaceId: 'space-1',
      nickname: '윤하',
      photoUrl: 'https://example.com/p.png',
      isHost: true,
      joinedAt: new Date('2026-12-07T01:00:00.000Z'),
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
      currentMembers: 2,
      status: 'COLLECTING',
      createdAt: new Date('2026-12-07T06:00:00.000Z'),
      sharedAt: new Date('2026-12-07T06:00:00.000Z'),
      votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
      ...votingState('COLLECTING'),
      myInput: {
        startingPointCompleted: true,
        tasteCompleted: false,
        placeProposalCompleted: false,
      },
      myVoteCompleted: false,
    },
  };
}

describe('MeController', () => {
  it('내 프로필·공간·모임 상태를 응답 DTO로 명시 매핑한다', () => {
    const controller = new MeController({} as unknown as MeProfileService);
    const session = createSession();

    const result = controller.getMe(session);

    expect(result).toEqual({
      profile: {
        id: 'profile-1',
        spaceId: 'space-1',
        nickname: '윤하',
        photoUrl: 'https://example.com/p.png',
        isHost: true,
        joinedAt: '2026-12-07T01:00:00.000Z',
      },
      space: {
        id: 'space-1',
        name: '강남번개',
      },
      meeting: {
        id: 'meeting-1',
        name: '강남번개',
        scheduledAt: '2026-12-10T10:00:00.000Z',
        expectedMembers: 4,
        currentMembers: 2,
        status: 'COLLECTING',
        createdAt: '2026-12-07T06:00:00.000Z',
        sharedAt: '2026-12-07T06:00:00.000Z',
        votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        ...votingState('COLLECTING'),
        myInput: {
          startingPointCompleted: true,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
        myVoteCompleted: false,
      },
    });
    expect(result).not.toHaveProperty('extraInternal');
  });

  it('PATCH /api/me는 수정된 프로필을 반영한 MeResponseDto를 반환한다', async () => {
    const updateMyProfile = vi.fn(async () => ({
      id: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
      joinedAt: new Date('2026-12-07T01:00:00.000Z'),
    }));
    const controller = new MeController({
      updateMyProfile,
    } as unknown as MeProfileService);
    const session = createSession();

    const result = await controller.updateMe(session, {
      nickname: '군고구마',
      photoUrl: null,
    });

    expect(updateMyProfile).toHaveBeenCalledWith({
      profileId: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
    });
    expect(result.profile).toEqual({
      id: 'profile-1',
      spaceId: 'space-1',
      nickname: '군고구마',
      photoUrl: null,
      isHost: true,
      joinedAt: '2026-12-07T01:00:00.000Z',
    });
    expect(result.space).toEqual({
      id: 'space-1',
      name: '강남번개',
    });
  });
});
