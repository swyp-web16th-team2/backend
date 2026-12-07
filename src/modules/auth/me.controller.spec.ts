import type { AuthenticatedSession } from './auth.entity.js';
import { MeController } from './me.controller.js';

describe('MeController', () => {
  it('내 프로필·공간·모임 상태를 응답 DTO로 명시 매핑한다', () => {
    const controller = new MeController();
    const session: AuthenticatedSession & { extraInternal?: string } = {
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
        myInput: {
          startingPointCompleted: true,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
      },
    };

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
        myInput: {
          startingPointCompleted: true,
          tasteCompleted: false,
          placeProposalCompleted: false,
        },
      },
    });
    expect('sessionId' in result).toBe(false);
    expect('extraInternal' in result).toBe(false);
  });
});
