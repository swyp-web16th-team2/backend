import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  MeetingEndTarget,
  SpaceHomeSnapshot,
} from './space-home.entity.js';
import type { SpaceHomeRepository } from './space-home.repository.js';
import { SpaceHomeService } from './space-home.service.js';

const spaceId = '11111111-1111-4111-8111-111111111111';
const meetingId = '33333333-3333-4333-8333-333333333333';
// 2026-12-07 20:00 KST
const now = new Date('2026-12-07T11:00:00.000Z');
// 2026-12-06 18:00 KST (어제 모임)
const scheduledAt = new Date('2026-12-06T09:00:00.000Z');

const place = {
  name: '서울숲',
  address: '서울 성동구 뚝섬로 273',
  latitude: 37.5444,
  longitude: 127.0374,
};

function snapshot(
  meeting: Partial<SpaceHomeSnapshot['meeting']> = {},
): SpaceHomeSnapshot {
  return {
    spaceId,
    spaceName: '강남번개',
    memberCount: 4,
    meeting: {
      id: meetingId,
      name: '연말 모임',
      status: 'CONFIRMED',
      scheduledAt,
      endedAt: null,
      confirmedPlace: place,
      ...meeting,
    },
  };
}

function endTarget(meeting: Partial<MeetingEndTarget> = {}): MeetingEndTarget {
  return {
    id: meetingId,
    status: 'CONFIRMED',
    scheduledAt,
    endedAt: null,
    ...meeting,
  };
}

function createService(repo: Partial<Record<keyof SpaceHomeRepository, any>>) {
  return new SpaceHomeService(repo as unknown as SpaceHomeRepository);
}

async function expectAppError(
  promise: Promise<unknown>,
  status: HttpStatus,
  code: string,
): Promise<void> {
  const err = await promise.catch((error: unknown) => error);
  expect(err).toBeInstanceOf(AppException);
  expect((err as AppException).getStatus()).toBe(status);
  expect((err as AppException).getResponse()).toMatchObject({ code });
}

describe('SpaceHomeService.getHome', () => {
  it('확정된 모임이면 장소와 D-Day를 포함하고, 모임장이 모임 다음 날 보면 canEnd가 true', async () => {
    const service = createService({
      findHomeSnapshot: vi.fn().mockResolvedValue(snapshot()),
    });

    await expect(service.getHome(spaceId, true, now)).resolves.toEqual({
      spaceId,
      spaceName: '강남번개',
      memberCount: 4,
      meetingId,
      meetingName: '연말 모임',
      status: 'CONFIRMED',
      scheduledAt,
      dDay: -1,
      isHost: true,
      confirmedPlace: place,
      canEnd: true,
      endedAt: null,
    });
  });

  it('모임원이면 canEnd가 false', async () => {
    const service = createService({
      findHomeSnapshot: vi.fn().mockResolvedValue(snapshot()),
    });

    const result = await service.getHome(spaceId, false, now);

    expect(result.isHost).toBe(false);
    expect(result.canEnd).toBe(false);
  });

  it('확정 전 상태면 장소 값이 있어도 confirmedPlace를 null로 내린다', async () => {
    const service = createService({
      findHomeSnapshot: vi
        .fn()
        .mockResolvedValue(snapshot({ status: 'VOTE_CLOSED' })),
    });

    const result = await service.getHome(spaceId, true, now);

    expect(result.confirmedPlace).toBeNull();
    expect(result.canEnd).toBe(false);
  });

  it('스페이스나 모임이 없으면 404 MEETING_NOT_FOUND', async () => {
    const service = createService({
      findHomeSnapshot: vi.fn().mockResolvedValue(null),
    });

    await expectAppError(
      service.getHome(spaceId, true, now),
      HttpStatus.NOT_FOUND,
      'MEETING_NOT_FOUND',
    );
  });
});

describe('SpaceHomeService.endMeeting', () => {
  const command = { spaceId, meetingId, isHost: true };

  it('모임장이 아니면 DB 조회 없이 403 HOST_ONLY_ACTION', async () => {
    const findMeetingInSpace = vi.fn();
    const service = createService({ findMeetingInSpace });

    await expectAppError(
      service.endMeeting({ ...command, isHost: false }, now),
      HttpStatus.FORBIDDEN,
      'HOST_ONLY_ACTION',
    );
    expect(findMeetingInSpace).not.toHaveBeenCalled();
  });

  it('이 스페이스의 모임이 아니면 404 MEETING_NOT_FOUND', async () => {
    const service = createService({
      findMeetingInSpace: vi.fn().mockResolvedValue(null),
    });

    await expectAppError(
      service.endMeeting(command, now),
      HttpStatus.NOT_FOUND,
      'MEETING_NOT_FOUND',
    );
  });

  it('확정 전이면 409 MEETING_NOT_CONFIRMED', async () => {
    const service = createService({
      findMeetingInSpace: vi
        .fn()
        .mockResolvedValue(endTarget({ status: 'VOTING' })),
    });

    await expectAppError(
      service.endMeeting(command, now),
      HttpStatus.CONFLICT,
      'MEETING_NOT_CONFIRMED',
    );
  });

  it('모임 당일이면 409 MEETING_NOT_FINISHED', async () => {
    const markMeetingEnded = vi.fn();
    const service = createService({
      findMeetingInSpace: vi
        .fn()
        .mockResolvedValue(
          endTarget({ scheduledAt: new Date('2026-12-07T12:00:00.000Z') }),
        ),
      markMeetingEnded,
    });

    await expectAppError(
      service.endMeeting(command, now),
      HttpStatus.CONFLICT,
      'MEETING_NOT_FINISHED',
    );
    expect(markMeetingEnded).not.toHaveBeenCalled();
  });

  it('조건을 만족하면 ENDED로 바꾸고 종료 시각을 돌려준다', async () => {
    const markMeetingEnded = vi.fn().mockResolvedValue(true);
    const service = createService({
      findMeetingInSpace: vi.fn().mockResolvedValue(endTarget()),
      markMeetingEnded,
    });

    await expect(service.endMeeting(command, now)).resolves.toEqual({
      meetingId,
      status: 'ENDED',
      endedAt: now,
    });
    expect(markMeetingEnded).toHaveBeenCalledWith(spaceId, meetingId, now);
  });

  it('이미 종료된 모임이면 업데이트 없이 현재 상태를 돌려준다(중복 요청)', async () => {
    const endedAt = new Date('2026-12-07T10:00:00.000Z');
    const markMeetingEnded = vi.fn();
    const service = createService({
      findMeetingInSpace: vi
        .fn()
        .mockResolvedValue(endTarget({ status: 'ENDED', endedAt })),
      markMeetingEnded,
    });

    await expect(service.endMeeting(command, now)).resolves.toEqual({
      meetingId,
      status: 'ENDED',
      endedAt,
    });
    expect(markMeetingEnded).not.toHaveBeenCalled();
  });

  it('동시에 다른 요청이 먼저 종료했으면 그 결과를 돌려준다', async () => {
    const endedAt = new Date('2026-12-07T10:59:59.000Z');
    const service = createService({
      findMeetingInSpace: vi
        .fn()
        .mockResolvedValueOnce(endTarget())
        .mockResolvedValueOnce(endTarget({ status: 'ENDED', endedAt })),
      markMeetingEnded: vi.fn().mockResolvedValue(false),
    });

    await expect(service.endMeeting(command, now)).resolves.toEqual({
      meetingId,
      status: 'ENDED',
      endedAt,
    });
  });
});
