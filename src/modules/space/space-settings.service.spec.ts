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
import type { SpaceSettingsRepository } from './space-settings.repository.js';
import { SpaceSettingsService } from './space-settings.service.js';

describe('SpaceSettingsService', () => {
  it('모임장 권한이면 SpaceSettingsRepository에 수정을 위임한다', async () => {
    const updateSpaceSettings = vi.fn(async () => ({
      spaceId: 'space-1',
      spaceName: '새공간명',
      meeting: {
        id: 'meeting-1',
        name: '송년회',
        scheduledAt: new Date('2026-12-25T18:00:00.000Z'),
        expectedMembers: 4,
        currentMembers: 2,
        status: 'CONFIRMED' as const,
      },
    }));

    const publishUpdated = vi.fn();
    const service = new SpaceSettingsService(
      { updateSpaceSettings } as unknown as SpaceSettingsRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    const scheduledAt = new Date('2026-12-25T18:00:00.000Z');
    const result = await service.updateSettings({
      spaceId: 'space-1',
      profileId: 'host-1',
      isHost: true,
      spaceName: '새공간명',
      meetingName: '송년회',
      scheduledAt,
    });

    expect(updateSpaceSettings).toHaveBeenCalledWith({
      spaceId: 'space-1',
      profileId: 'host-1',
      isHost: true,
      spaceName: '새공간명',
      meetingName: '송년회',
      scheduledAt,
    });
    expect(result.spaceName).toBe('새공간명');
    expect(result.meeting?.name).toBe('송년회');
    expect(publishUpdated).toHaveBeenCalledWith('space-1', 'settings_updated');
  });

  it('모임장이 아니면 repository를 부르지 않고 403 HOST_ONLY_ACTION을 던진다', async () => {
    const updateSpaceSettings = vi.fn();
    const publishUpdated = vi.fn();
    const service = new SpaceSettingsService(
      { updateSpaceSettings } as unknown as SpaceSettingsRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    try {
      await service.updateSettings({
        spaceId: 'space-1',
        profileId: 'member-1',
        isHost: false,
        spaceName: '새공간명',
      });
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const appError = error as AppException;
      expect(appError.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((appError.getResponse() as ErrorResponseBody).code).toBe(
        'HOST_ONLY_ACTION',
      );
    }
    expect(updateSpaceSettings).not.toHaveBeenCalled();
    expect(publishUpdated).not.toHaveBeenCalled();
  });
});
