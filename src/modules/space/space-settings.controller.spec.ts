import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  AppException,
  type ErrorResponseBody,
} from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceSettingsController } from './space-settings.controller.js';
import type { SpaceSettingsService } from './space-settings.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_ROOM_ID = '660e8400-e29b-41d4-a716-446655440000';

function createSession(spaceId: string, isHost: boolean): AuthenticatedSession {
  return {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-07T00:00:00.000Z'),
    expiresAt: new Date('2026-12-14T00:00:00.000Z'),
    profile: {
      id: 'profile-1',
      spaceId,
      nickname: '모임장',
      photoUrl: null,
      isHost,
      joinedAt: new Date('2026-12-07T00:00:00.000Z'),
    },
    space: {
      id: spaceId,
      name: '강남번개',
    },
    latestMeeting: null,
  };
}

describe('SpaceSettingsController', () => {
  it('PATCH /api/spaces/:roomId는 수정된 공간·모임 설정을 명시 매핑해 반환한다', async () => {
    const updateSettings = vi.fn(async () => ({
      spaceId: ROOM_ID,
      spaceName: '대학동기',
      meeting: {
        id: 'meeting-1',
        name: '신년회',
        scheduledAt: new Date('2026-12-30T19:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 2,
        status: 'COLLECTING' as const,
        createdAt: new Date('2026-12-07T06:00:00.000Z'),
        sharedAt: new Date('2026-12-07T06:00:00.000Z'),
        votingAutoStartAt: new Date('2026-12-09T06:00:00.000Z'),
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      },
    }));

    const controller = new SpaceSettingsController({
      updateSettings,
    } as unknown as SpaceSettingsService);

    const response = await controller.updateSpaceSettings(
      ROOM_ID,
      createSession(ROOM_ID, true),
      {
        spaceName: '대학동기',
        meetingName: '신년회',
        scheduledAt: '2026-12-30T19:00:00.000Z',
      },
    );

    expect(updateSettings).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      profileId: 'profile-1',
      isHost: true,
      spaceName: '대학동기',
      meetingName: '신년회',
      scheduledAt: new Date('2026-12-30T19:00:00.000Z'),
    });
    expect(response).toEqual({
      spaceId: ROOM_ID,
      spaceName: '대학동기',
      meeting: {
        id: 'meeting-1',
        name: '신년회',
        scheduledAt: '2026-12-30T19:00:00.000Z',
        expectedMembers: 4,
        currentMembers: 2,
        status: 'COLLECTING',
        createdAt: '2026-12-07T06:00:00.000Z',
        sharedAt: '2026-12-07T06:00:00.000Z',
        votingAutoStartAt: '2026-12-09T06:00:00.000Z',
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      },
    });
  });

  it('다른 모임 공간 세션으로 호출하면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const updateSettings = vi.fn();
    const controller = new SpaceSettingsController({
      updateSettings,
    } as unknown as SpaceSettingsService);

    try {
      await controller.updateSpaceSettings(
        ROOM_ID,
        createSession(OTHER_ROOM_ID, true),
        { spaceName: '새이름' },
      );
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appError = error as AppException;
      expect(appError.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((appError.getResponse() as ErrorResponseBody).code).toBe(
        'SPACE_ACCESS_DENIED',
      );
    }
    expect(updateSettings).not.toHaveBeenCalled();
  });
});
