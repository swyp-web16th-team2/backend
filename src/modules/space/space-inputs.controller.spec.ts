import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceInputsController } from './space-inputs.controller.js';
import type {
  SpaceInputsResult,
  SpaceInputsService,
} from './space-inputs.service.js';

describe('SpaceInputsController', () => {
  const spaceId = '11111111-1111-4111-8111-111111111111';
  const session: AuthenticatedSession = {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-07T04:00:00.000Z'),
    expiresAt: new Date('2026-12-14T04:00:00.000Z'),
    profile: {
      id: 'p-host',
      spaceId,
      nickname: '윤하',
      photoUrl: null,
      isHost: true,
      joinedAt: new Date('2026-12-07T04:00:00.000Z'),
    },
    space: { id: spaceId, name: '강남번개' },
    latestMeeting: null,
  };

  it('다른 스페이스 roomId면 403 SPACE_ACCESS_DENIED', async () => {
    const getInputs = vi.fn();
    const controller = new SpaceInputsController({
      getInputs,
    } as unknown as SpaceInputsService);
    const err = await controller
      .getInputs('22222222-2222-4222-8222-222222222222', session)
      .catch((e: unknown) => e);
    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(getInputs).not.toHaveBeenCalled();
  });

  it('응답 모양으로 매핑하고 isMe·ISO 시각·votingAutoStartAt을 채운다', async () => {
    const result: SpaceInputsResult & { internal?: string } = {
      spaceId,
      meetingId: 'm1',
      meetingStatus: 'COLLECTING',
      expectedMembers: 4,
      currentMembers: 3,
      completedMembers: 2,
      canStartVoting: true,
      createdAt: new Date('2026-12-07T00:00:00.000Z'),
      sharedAt: new Date('2026-12-07T06:00:00.000Z'),
      internal: 'secret',
      members: [
        {
          profileId: 'p-host',
          nickname: '윤하',
          photoUrl: null,
          isHost: true,
          startingPointName: '강남역',
          completedAt: new Date('2026-12-07T06:05:00.000Z'),
        },
        {
          profileId: 'p-2',
          nickname: '민수',
          photoUrl: '/a.png',
          isHost: false,
          startingPointName: '홍대입구역',
          completedAt: new Date('2026-12-07T07:00:00.000Z'),
        },
      ],
    };
    const controller = new SpaceInputsController({
      getInputs: vi.fn().mockResolvedValue(result),
    } as unknown as SpaceInputsService);

    await expect(controller.getInputs(spaceId, session)).resolves.toEqual({
      spaceId,
      meetingId: 'm1',
      meetingStatus: 'COLLECTING',
      expectedMembers: 4,
      currentMembers: 3,
      completedMembers: 2,
      canStartVoting: true,
      createdAt: '2026-12-07T00:00:00.000Z',
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
      members: [
        {
          profileId: 'p-host',
          nickname: '윤하',
          photoUrl: null,
          isHost: true,
          isMe: true,
          startingPointName: '강남역',
          completedAt: '2026-12-07T06:05:00.000Z',
        },
        {
          profileId: 'p-2',
          nickname: '민수',
          photoUrl: '/a.png',
          isHost: false,
          isMe: false,
          startingPointName: '홍대입구역',
          completedAt: '2026-12-07T07:00:00.000Z',
        },
      ],
    });
  });
});
