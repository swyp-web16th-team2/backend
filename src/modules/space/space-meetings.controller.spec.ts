import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  AppException,
  type ErrorResponseBody,
} from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceMeetingsController } from './space-meetings.controller.js';
import type { SpaceMeetingsService } from './space-meetings.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_ROOM_ID = '660e8400-e29b-41d4-a716-446655440000';

function createSession(spaceId: string, isHost: boolean): AuthenticatedSession {
  return {
    sessionId: 'session-1',
    createdAt: new Date('2026-12-08T00:00:00.000Z'),
    expiresAt: new Date('2026-12-15T00:00:00.000Z'),
    profile: {
      id: 'profile-1',
      spaceId,
      nickname: '모임장',
      photoUrl: null,
      isHost,
      joinedAt: new Date('2026-12-08T00:00:00.000Z'),
    },
    space: {
      id: spaceId,
      name: '돼지꿀꿀모여라',
    },
    latestMeeting: null,
  };
}

describe('SpaceMeetingsController', () => {
  it('POST /api/spaces/:roomId/meetings는 새 모임 요약 정보를 ISO UTC 문자열로 직렬화해 반환한다', async () => {
    const createMeeting = vi.fn(async () => ({
      spaceId: ROOM_ID,
      spaceName: '돼지꿀꿀모여라',
      meeting: {
        id: 'meeting-2',
        name: '신년번개',
        scheduledAt: new Date('2027-01-02T01:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 3,
        status: 'COLLECTING' as const,
        createdAt: new Date('2026-12-08T07:00:00.000Z'),
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      },
    }));

    const controller = new SpaceMeetingsController({
      createMeeting,
    } as unknown as SpaceMeetingsService);

    const response = await controller.createMeeting(
      ROOM_ID,
      createSession(ROOM_ID, true),
      {
        meetingName: '신년번개',
        scheduledAt: '2027-01-02T10:00:00+09:00',
        expectedMembers: 4,
      },
    );

    expect(createMeeting).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      profileId: 'profile-1',
      isHost: true,
      meetingName: '신년번개',
      scheduledAt: new Date('2027-01-02T01:00:00.000Z'),
      expectedMembers: 4,
    });
    expect(response).toEqual({
      spaceId: ROOM_ID,
      spaceName: '돼지꿀꿀모여라',
      meeting: {
        id: 'meeting-2',
        name: '신년번개',
        scheduledAt: '2027-01-02T01:00:00.000Z',
        expectedMembers: 4,
        currentMembers: 3,
        status: 'COLLECTING',
        createdAt: '2026-12-08T07:00:00.000Z',
        sharedAt: null,
        votingAutoStartAt: null,
        isVotingCompleted: false,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      },
    });
  });

  it('다른 모임 공간 세션으로 요청하면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const createMeeting = vi.fn();
    const controller = new SpaceMeetingsController({
      createMeeting,
    } as unknown as SpaceMeetingsService);

    let thrown: AppException | null = null;
    try {
      await controller.createMeeting(
        ROOM_ID,
        createSession(OTHER_ROOM_ID, true),
        {
          meetingName: '신년번개',
          scheduledAt: '2027-01-02T10:00:00+09:00',
        },
      );
    } catch (error) {
      thrown = error as AppException;
    }

    expect(thrown).toBeInstanceOf(AppException);
    expect(thrown?.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(thrown?.getResponse() as ErrorResponseBody).toEqual({
      code: 'SPACE_ACCESS_DENIED',
      message: '해당 모임 공간에 속한 프로필이 아닙니다.',
    });
    expect(createMeeting).not.toHaveBeenCalled();
  });
});
