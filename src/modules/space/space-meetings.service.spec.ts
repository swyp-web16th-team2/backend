import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nestjs-cls/transactional', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@nestjs-cls/transactional')>();
  return {
    ...actual,
    Transactional:
      () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
        descriptor,
  };
});

import {
  AppException,
  type ErrorResponseBody,
} from '../../common/exceptions/app.exception.js';
import type { SpaceCollectingGateway } from './space-collecting.gateway.js';
import type { SpaceMeetingsRepository } from './space-meetings.repository.js';
import { SpaceMeetingsService } from './space-meetings.service.js';

const SPACE_ID = '550e8400-e29b-41d4-a716-446655440000';
const PROFILE_ID = '770e8400-e29b-41d4-a716-446655440000';

describe('SpaceMeetingsService', () => {
  it('모임장이 아니면 403 HOST_ONLY_ACTION을 던지고 레포지토리와 게이트웨이를 호출하지 않는다', async () => {
    const createMeetingInSpace = vi.fn();
    const publishUpdated = vi.fn();
    const service = new SpaceMeetingsService(
      { createMeetingInSpace } as unknown as SpaceMeetingsRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    let thrown: AppException | null = null;
    try {
      await service.createMeeting({
        spaceId: SPACE_ID,
        profileId: PROFILE_ID,
        isHost: false,
        meetingName: '신년번개',
        scheduledAt: new Date('2027-01-02T01:00:00.000Z'),
      });
    } catch (error) {
      thrown = error as AppException;
    }

    expect(thrown).toBeInstanceOf(AppException);
    expect(thrown?.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(thrown?.getResponse() as ErrorResponseBody).toEqual({
      code: 'HOST_ONLY_ACTION',
      message: '모임장만 새 모임을 추가할 수 있습니다.',
    });
    expect(createMeetingInSpace).not.toHaveBeenCalled();
    expect(publishUpdated).not.toHaveBeenCalled();
  });

  it('생성 커밋 후 settings_updated 소켓 이벤트를 발행하고 결과를 반환한다', async () => {
    const expectedResult = {
      spaceId: SPACE_ID,
      spaceName: '돼지꿀꿀모여라',
      meeting: {
        id: '880e8400-e29b-41d4-a716-446655440000',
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
    };
    const createMeetingInSpace = vi.fn().mockResolvedValue(expectedResult);
    const publishUpdated = vi.fn().mockResolvedValue(undefined);
    const service = new SpaceMeetingsService(
      { createMeetingInSpace } as unknown as SpaceMeetingsRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    const result = await service.createMeeting({
      spaceId: SPACE_ID,
      profileId: PROFILE_ID,
      isHost: true,
      meetingName: '신년번개',
      scheduledAt: new Date('2027-01-02T01:00:00.000Z'),
      expectedMembers: 4,
    });

    expect(result).toEqual(expectedResult);
    expect(createMeetingInSpace).toHaveBeenCalledTimes(1);
    expect(publishUpdated).toHaveBeenCalledWith(SPACE_ID, 'settings_updated');
  });

  it('트랜잭션 예외가 발생하면 소켓 이벤트를 발행하지 않는다', async () => {
    const createMeetingInSpace = vi
      .fn()
      .mockRejectedValue(
        new AppException(
          HttpStatus.CONFLICT,
          'MEETING_ALREADY_IN_PROGRESS',
          '진행 중인 모임이 있어 새 모임을 추가할 수 없습니다.',
        ),
      );
    const publishUpdated = vi.fn();
    const service = new SpaceMeetingsService(
      { createMeetingInSpace } as unknown as SpaceMeetingsRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    await expect(
      service.createMeeting({
        spaceId: SPACE_ID,
        profileId: PROFILE_ID,
        isHost: true,
        meetingName: '신년번개',
        scheduledAt: new Date('2027-01-02T01:00:00.000Z'),
      }),
    ).rejects.toThrow('진행 중인 모임이 있어 새 모임을 추가할 수 없습니다.');
    expect(publishUpdated).not.toHaveBeenCalled();
  });
});
