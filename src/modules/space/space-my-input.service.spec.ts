import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';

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

import { AppException } from '../../common/exceptions/app.exception.js';
import type { SpaceCollectingGateway } from './space-collecting.gateway.js';
import type { MyInputResult } from './space-my-input.entity.js';
import type { SpaceMyInputRepository } from './space-my-input.repository.js';
import { SpaceMyInputService } from './space-my-input.service.js';

describe('SpaceMyInputService', () => {
  const sampleResult: MyInputResult = {
    spaceId: 'space-1',
    meetingId: 'meeting-1',
    meetingStatus: 'COLLECTING',
    completed: true,
    startingPoint: {
      name: '강남역',
      address: '서울 강남구 강남대로 396',
      latitude: 37.4979,
      longitude: 127.0276,
      completedAt: new Date('2026-12-07T05:00:00.000Z'),
    },
    tastes: ['맛집', '카페', '야경'],
    tasteCompletedAt: new Date('2026-12-07T05:00:00.000Z'),
    proposedPlace: {
      candidateId: 'cand-1',
      name: '서울숲공원',
      category: '공원',
      address: '서울 성동구 뚝섬로 273',
      subwayLine: '서울숲역',
      latitude: 37.5444,
      longitude: 127.0374,
      externalPlaceId: 'kakao-123',
    },
    placeProposalSkipped: false,
    placeProposalCompletedAt: new Date('2026-12-07T05:00:00.000Z'),
    progress: {
      expectedMembers: 4,
      completedMembers: 1,
    },
  };

  it('getMyInput은 최신 모임 입력이 조회되면 그대로 반환하고 없으면 404 MEETING_NOT_FOUND를 던진다', async () => {
    const repo = {
      findMyInputByProfile: vi
        .fn()
        .mockResolvedValueOnce(sampleResult)
        .mockResolvedValueOnce(null),
      lockMeetingAndUpsertMyInput: vi.fn(),
    } as unknown as SpaceMyInputRepository;

    const service = new SpaceMyInputService(repo, {
      publishUpdated: vi.fn(),
    } as unknown as SpaceCollectingGateway);

    await expect(service.getMyInput('space-1', 'profile-1')).resolves.toEqual(
      sampleResult,
    );

    const err = await service
      .getMyInput('space-1', 'profile-1')
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });

  it('upsertMyInput은 repository.lockMeetingAndUpsertMyInput에 위임해 결과를 반환한다', async () => {
    const lockMeetingAndUpsertMyInput = vi.fn().mockResolvedValue(sampleResult);
    const repo = {
      findMyInputByProfile: vi.fn(),
      lockMeetingAndUpsertMyInput,
    } as unknown as SpaceMyInputRepository;

    const publishUpdated = vi.fn();
    const service = new SpaceMyInputService(repo, {
      publishUpdated,
    } as unknown as SpaceCollectingGateway);
    const command = {
      spaceId: 'space-1',
      profileId: 'profile-1',
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
      },
      tastes: ['맛집', '카페', '야경'],
      proposedPlace: null,
    };

    const result = await service.upsertMyInput(command);
    expect(result).toEqual(sampleResult);
    expect(lockMeetingAndUpsertMyInput).toHaveBeenCalledWith(command);
    expect(publishUpdated).toHaveBeenCalledWith('space-1', 'input_updated');
  });

  it('upsertMyInput이 실패하면 이벤트를 발행하지 않는다', async () => {
    const publishUpdated = vi.fn();
    const service = new SpaceMyInputService(
      {
        lockMeetingAndUpsertMyInput: vi.fn().mockRejectedValue(new Error('x')),
      } as unknown as SpaceMyInputRepository,
      { publishUpdated } as unknown as SpaceCollectingGateway,
    );

    await expect(
      service.upsertMyInput({ spaceId: 'space-1' } as never),
    ).rejects.toThrow('x');
    expect(publishUpdated).not.toHaveBeenCalled();
  });
});
