import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceShareController } from './space-share.controller.js';
import type { SpaceShareResult } from './space-share.entity.js';
import type { SpaceShareService } from './space-share.service.js';

describe('SpaceShareController', () => {
  const spaceId = '11111111-1111-4111-8111-111111111111';
  const hostSession: AuthenticatedSession = {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-07T04:00:00.000Z'),
    expiresAt: new Date('2026-12-14T04:00:00.000Z'),
    profile: {
      id: 'profile-1',
      spaceId,
      nickname: '윤하',
      photoUrl: null,
      isHost: true,
      joinedAt: new Date('2026-12-07T04:00:00.000Z'),
    },
    space: {
      id: spaceId,
      name: '강남번개',
    },
    latestMeeting: null,
  };

  it('다른 스페이스의 roomId로 호출하면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const recordShare = vi.fn();
    const service = { recordShare } as unknown as SpaceShareService;
    const controller = new SpaceShareController(service);

    const err = await controller
      .shareSpace('22222222-2222-4222-8222-222222222222', hostSession)
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'SPACE_ACCESS_DENIED',
    });
    expect(recordShare).not.toHaveBeenCalled();
  });

  it('sharedAt null 및 설정된 결과를 명시적 DTO로 매핑하고 추가 필드는 노출하지 않는다', async () => {
    const nullResult: SpaceShareResult = {
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: null,
      votingAutoStartAt: null,
    };
    const recordedResult: SpaceShareResult & { internal?: string } = {
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: new Date('2026-12-07T06:00:00.000Z'),
      votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
      internal: 'secret',
    };

    const recordShare = vi
      .fn()
      .mockResolvedValueOnce(nullResult)
      .mockResolvedValueOnce(recordedResult);
    const service = { recordShare } as unknown as SpaceShareService;
    const controller = new SpaceShareController(service);

    const memberSession: AuthenticatedSession = {
      ...hostSession,
      profile: { ...hostSession.profile, id: 'profile-2', isHost: false },
    };

    await expect(
      controller.shareSpace(spaceId, memberSession),
    ).resolves.toEqual({
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: null,
      votingAutoStartAt: null,
    });
    expect(recordShare).toHaveBeenNthCalledWith(1, { spaceId, isHost: false });

    const res = await controller.shareSpace(spaceId, hostSession);
    expect(res).toEqual({
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
    });
    expect('internal' in res).toBe(false);
    expect(recordShare).toHaveBeenNthCalledWith(2, { spaceId, isHost: true });
  });

  it('GET /spaces/:roomId/share는 멤버십 확인 후 읽기 전용 공유 상태를 반환한다', async () => {
    const getShare = vi.fn().mockResolvedValue({
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: new Date('2026-12-07T06:00:00.000Z'),
      votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
    } satisfies SpaceShareResult);
    const service = { getShare } as unknown as SpaceShareService;
    const controller = new SpaceShareController(service);

    await expect(
      controller.getShareStatus(spaceId, hostSession),
    ).resolves.toEqual({
      spaceId,
      meetingId: 'meeting-1',
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
    });
    expect(getShare).toHaveBeenCalledWith(spaceId);
  });
});
