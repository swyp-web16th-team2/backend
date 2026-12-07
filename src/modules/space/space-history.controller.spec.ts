import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceHistoryController } from './space-history.controller.js';
import type { SpaceHistoryResult } from './space-history.entity.js';
import type { SpaceHistoryService } from './space-history.service.js';

describe('SpaceHistoryController', () => {
  const session: AuthenticatedSession = {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-07T04:00:00.000Z'),
    expiresAt: new Date('2026-12-14T04:00:00.000Z'),
    profile: {
      id: 'profile-1',
      spaceId: '11111111-1111-4111-8111-111111111111',
      nickname: '윤하',
      photoUrl: null,
      isHost: true,
      joinedAt: new Date('2026-12-07T04:00:00.000Z'),
    },
    space: {
      id: '11111111-1111-4111-8111-111111111111',
      name: '강남번개',
    },
    latestMeeting: null,
  };

  it('다른 스페이스의 roomId로 조회하면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const getHistory = vi.fn();
    const service = { getHistory } as unknown as SpaceHistoryService;
    const controller = new SpaceHistoryController(service);

    const err = await controller
      .getHistory('22222222-2222-4222-8222-222222222222', session)
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'SPACE_ACCESS_DENIED',
    });
    expect(getHistory).not.toHaveBeenCalled();
  });

  it('빈 히스토리와 종료된 모임 목록을 명시적 DTO로 매핑하고 추가 필드는 노출하지 않는다', async () => {
    const emptyResult: SpaceHistoryResult = {
      spaceId: session.space.id,
      items: [],
    };
    const populatedResult: SpaceHistoryResult & { secret?: string } = {
      spaceId: session.space.id,
      secret: 'leaked-root',
      items: [
        Object.assign(
          {
            meetingId: 'meeting-2',
            name: '우리우정뽀레버',
            scheduledAt: new Date('2027-02-14T10:30:00.000Z'),
            endedAt: new Date('2027-02-15T00:00:00.000Z'),
            expectedMembers: 3,
            participantCount: 3,
            confirmedPlace: {
              name: '서울숲',
              address: '서울 성동구 뚝섬로 273',
              latitude: 37.5444,
              longitude: 127.0374,
            },
          },
          { confirmedCandidateId: 'cand-secret' },
        ),
      ],
    };

    const getHistory = vi
      .fn()
      .mockResolvedValueOnce(emptyResult)
      .mockResolvedValueOnce(populatedResult);
    const service = { getHistory } as unknown as SpaceHistoryService;
    const controller = new SpaceHistoryController(service);

    await expect(
      controller.getHistory(session.space.id, session),
    ).resolves.toEqual({
      spaceId: session.space.id,
      items: [],
    });

    const populatedResponse = await controller.getHistory(
      session.space.id,
      session,
    );
    expect(populatedResponse).toEqual({
      spaceId: session.space.id,
      items: [
        {
          meetingId: 'meeting-2',
          name: '우리우정뽀레버',
          scheduledAt: '2027-02-14T10:30:00.000Z',
          endedAt: '2027-02-15T00:00:00.000Z',
          expectedMembers: 3,
          participantCount: 3,
          confirmedPlace: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
        },
      ],
    });
    expect('secret' in populatedResponse).toBe(false);
    expect('confirmedCandidateId' in populatedResponse.items[0]).toBe(false);
  });
});
