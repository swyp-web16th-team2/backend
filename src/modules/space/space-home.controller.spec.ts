import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceHomeController } from './space-home.controller.js';
import type { SpaceHomeResult } from './space-home.entity.js';
import type { SpaceHomeService } from './space-home.service.js';

describe('SpaceHomeController', () => {
  const spaceId = '11111111-1111-4111-8111-111111111111';
  const otherSpaceId = '22222222-2222-4222-8222-222222222222';
  const meetingId = '33333333-3333-4333-8333-333333333333';
  const hostSession: AuthenticatedSession = {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-07T04:00:00.000Z'),
    expiresAt: new Date('2026-12-14T04:00:00.000Z'),
    profile: {
      id: 'profile-1',
      spaceId,
      nickname: '태일',
      photoUrl: null,
      isHost: true,
      joinedAt: new Date('2026-12-07T04:00:00.000Z'),
    },
    space: { id: spaceId, name: '강남번개' },
    latestMeeting: null,
  };

  it('다른 스페이스의 roomId면 서비스 호출 없이 403 SPACE_ACCESS_DENIED', async () => {
    const getHome = vi.fn();
    const endMeeting = vi.fn();
    const controller = new SpaceHomeController({
      getHome,
      endMeeting,
    } as unknown as SpaceHomeService);

    for (const call of [
      () => controller.getHome(otherSpaceId, hostSession),
      () => controller.endMeeting(otherSpaceId, meetingId, hostSession),
    ]) {
      const err = await call().catch((error: unknown) => error);
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((err as AppException).getResponse()).toMatchObject({
        code: 'SPACE_ACCESS_DENIED',
      });
    }
    expect(getHome).not.toHaveBeenCalled();
    expect(endMeeting).not.toHaveBeenCalled();
  });

  it('홈 결과를 명시적 DTO로 매핑하고 추가 필드는 노출하지 않는다', async () => {
    const result: SpaceHomeResult & { internal?: string } = {
      spaceId,
      spaceName: '강남번개',
      memberCount: 4,
      meetingId,
      meetingName: '연말 모임',
      status: 'CONFIRMED',
      scheduledAt: new Date('2026-12-10T09:00:00.000Z'),
      dDay: 3,
      isHost: true,
      confirmedPlace: {
        name: '서울숲',
        address: '서울 성동구 뚝섬로 273',
        latitude: 37.5444,
        longitude: 127.0374,
      },
      canEnd: false,
      endedAt: null,
      internal: 'secret',
    };
    const getHome = vi.fn().mockResolvedValue(result);
    const controller = new SpaceHomeController({
      getHome,
    } as unknown as SpaceHomeService);

    const res = await controller.getHome(spaceId, hostSession);

    expect(getHome).toHaveBeenCalledWith(spaceId, true);
    expect(res).toEqual({
      spaceId,
      spaceName: '강남번개',
      memberCount: 4,
      meetingId,
      meetingName: '연말 모임',
      status: 'CONFIRMED',
      scheduledAt: '2026-12-10T09:00:00.000Z',
      dDay: 3,
      isHost: true,
      confirmedPlace: {
        name: '서울숲',
        address: '서울 성동구 뚝섬로 273',
        latitude: 37.5444,
        longitude: 127.0374,
      },
      canEnd: false,
      endedAt: null,
    });
    expect('internal' in res).toBe(false);
  });

  it('모임 종료 시 세션의 모임장 여부를 넘기고 결과를 DTO로 매핑한다', async () => {
    const endMeeting = vi.fn().mockResolvedValue({
      meetingId,
      status: 'ENDED',
      endedAt: new Date('2026-12-07T11:00:00.000Z'),
    });
    const controller = new SpaceHomeController({
      endMeeting,
    } as unknown as SpaceHomeService);
    const memberSession: AuthenticatedSession = {
      ...hostSession,
      profile: { ...hostSession.profile, isHost: false },
    };

    await expect(
      controller.endMeeting(spaceId, meetingId, memberSession),
    ).resolves.toEqual({
      meetingId,
      status: 'ENDED',
      endedAt: '2026-12-07T11:00:00.000Z',
    });
    expect(endMeeting).toHaveBeenCalledWith({
      spaceId,
      meetingId,
      isHost: false,
    });
  });
});
