import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  AUTO_VOTING_DELAY_MS,
  computeVotingAutoStartAt,
  type SpaceShareResult,
} from './space-share.entity.js';
import type { SpaceShareRepository } from './space-share.repository.js';
import { SpaceShareService } from './space-share.service.js';

describe('SpaceShareService', () => {
  it('computeVotingAutoStartAt는 null이면 null, 시각이 있으면 +48시간을 반환한다', () => {
    expect(computeVotingAutoStartAt(null)).toBeNull();

    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const autoStartAt = computeVotingAutoStartAt(sharedAt);
    expect(autoStartAt?.getTime()).toBe(
      sharedAt.getTime() + AUTO_VOTING_DELAY_MS,
    );
    expect(autoStartAt?.toISOString()).toBe('2026-12-09T06:00:00.000Z');
  });

  it('recordShare는 repository 결과를 반환하거나 null이면 404 MEETING_NOT_FOUND를 던진다', async () => {
    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const expected: SpaceShareResult = {
      spaceId: 'space-1',
      meetingId: 'meeting-1',
      sharedAt,
      votingAutoStartAt: computeVotingAutoStartAt(sharedAt),
    };

    const recordMeetingShare = vi
      .fn()
      .mockResolvedValueOnce(expected)
      .mockResolvedValueOnce(null);
    const repo = { recordMeetingShare } as unknown as SpaceShareRepository;
    const service = new SpaceShareService(repo);

    await expect(
      service.recordShare({ spaceId: 'space-1', isHost: true }),
    ).resolves.toEqual(expected);
    expect(recordMeetingShare).toHaveBeenCalledWith({
      spaceId: 'space-1',
      isHost: true,
    });

    const err = await service
      .recordShare({ spaceId: 'space-1', isHost: true })
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });

  it('getShare는 repository 결과를 반환하거나 null이면 404 MEETING_NOT_FOUND를 던진다', async () => {
    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const expected: SpaceShareResult = {
      spaceId: 'space-1',
      meetingId: 'meeting-1',
      sharedAt,
      votingAutoStartAt: computeVotingAutoStartAt(sharedAt),
    };

    const findMeetingShare = vi
      .fn()
      .mockResolvedValueOnce(expected)
      .mockResolvedValueOnce(null);
    const repo = { findMeetingShare } as unknown as SpaceShareRepository;
    const service = new SpaceShareService(repo);

    await expect(service.getShare('space-1')).resolves.toEqual(expected);
    expect(findMeetingShare).toHaveBeenCalledWith('space-1');

    const err = await service
      .getShare('space-1')
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });

  it('hasSpace는 spaceExists 결과를 그대로 반환한다', async () => {
    const spaceExists = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const repo = { spaceExists } as unknown as SpaceShareRepository;
    const service = new SpaceShareService(repo);

    await expect(service.hasSpace('space-1')).resolves.toBe(true);
    await expect(service.hasSpace('space-2')).resolves.toBe(false);
  });
});
