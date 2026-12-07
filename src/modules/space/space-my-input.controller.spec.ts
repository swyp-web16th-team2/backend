import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { SpaceMyInputController } from './space-my-input.controller.js';
import type { MyInputResult } from './space-my-input.entity.js';
import type { SpaceMyInputService } from './space-my-input.service.js';

describe('SpaceMyInputController', () => {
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

  it('GET /spaces/:roomId/my-input은 본인 스페이스가 아니면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const getMyInput = vi.fn();
    const service = {
      getMyInput,
      upsertMyInput: vi.fn(),
    } as unknown as SpaceMyInputService;
    const controller = new SpaceMyInputController(service);

    const err = await controller
      .getMyInput('22222222-2222-4222-8222-222222222222', session)
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'SPACE_ACCESS_DENIED',
    });
    expect(getMyInput).not.toHaveBeenCalled();
  });

  it('PUT /spaces/:roomId/my-input은 본인 스페이스가 아니면 403 SPACE_ACCESS_DENIED를 던진다', async () => {
    const upsertMyInput = vi.fn();
    const service = {
      getMyInput: vi.fn(),
      upsertMyInput,
    } as unknown as SpaceMyInputService;
    const controller = new SpaceMyInputController(service);

    const err = await controller
      .upsertMyInput(
        '22222222-2222-4222-8222-222222222222',
        {
          startingPoint: {
            name: '강남역',
            address: '서울 강남구',
            latitude: 37.5,
            longitude: 127.0,
          },
          tastes: ['맛집', '카페', '야경'],
        },
        session,
      )
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'SPACE_ACCESS_DENIED',
    });
    expect(upsertMyInput).not.toHaveBeenCalled();
  });

  it('GET /spaces/:roomId/my-input은 빈 입력 상태를 명시적 DTO로 매핑한다', async () => {
    const emptyResult: MyInputResult & { secret?: string } = {
      spaceId: session.space.id,
      meetingId: 'meeting-1',
      meetingStatus: 'COLLECTING',
      completed: false,
      startingPoint: null,
      tastes: [],
      tasteCompletedAt: null,
      proposedPlace: null,
      placeProposalSkipped: false,
      placeProposalCompletedAt: null,
      progress: {
        expectedMembers: 4,
        completedMembers: 0,
      },
      secret: 'should-not-leak',
    };
    const service = {
      getMyInput: vi.fn().mockResolvedValue(emptyResult),
      upsertMyInput: vi.fn(),
    } as unknown as SpaceMyInputService;
    const controller = new SpaceMyInputController(service);

    const response = await controller.getMyInput(session.space.id, session);
    expect(response).toEqual({
      spaceId: session.space.id,
      meetingId: 'meeting-1',
      meetingStatus: 'COLLECTING',
      completed: false,
      startingPoint: null,
      tastes: [],
      tasteCompletedAt: null,
      proposedPlace: null,
      placeProposalSkipped: false,
      placeProposalCompletedAt: null,
      progress: {
        expectedMembers: 4,
        completedMembers: 0,
      },
    });
    expect('secret' in response).toBe(false);
  });

  it('PUT /spaces/:roomId/my-input은 누락된 선택 필드를 null로 정규화하고 명시적 DTO를 반환한다', async () => {
    const savedAt = new Date('2026-12-07T05:10:00.000Z');
    const savedResult: MyInputResult & { internalFlag?: boolean } = {
      spaceId: session.space.id,
      meetingId: 'meeting-1',
      meetingStatus: 'COLLECTING',
      completed: true,
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
        completedAt: savedAt,
      },
      tastes: ['맛집', '카페', '야경'],
      tasteCompletedAt: savedAt,
      proposedPlace: {
        candidateId: 'cand-1',
        name: '서울숲공원',
        category: null,
        address: '서울 성동구 뚝섬로 273',
        subwayLine: null,
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: null,
      },
      placeProposalSkipped: false,
      placeProposalCompletedAt: savedAt,
      progress: {
        expectedMembers: 4,
        completedMembers: 1,
      },
      internalFlag: true,
    };
    const upsertMyInput = vi.fn().mockResolvedValue(savedResult);
    const service = {
      getMyInput: vi.fn(),
      upsertMyInput,
    } as unknown as SpaceMyInputService;
    const controller = new SpaceMyInputController(service);

    const response = await controller.upsertMyInput(
      session.space.id,
      {
        startingPoint: {
          name: '강남역',
          address: '서울 강남구 강남대로 396',
          latitude: 37.4979,
          longitude: 127.0276,
        },
        tastes: ['맛집', '카페', '야경'],
        proposedPlace: {
          name: '서울숲공원',
          address: '서울 성동구 뚝섬로 273',
          latitude: 37.5444,
          longitude: 127.0374,
        },
      },
      session,
    );

    expect(upsertMyInput).toHaveBeenCalledWith({
      spaceId: session.space.id,
      profileId: session.profile.id,
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
      },
      tastes: ['맛집', '카페', '야경'],
      proposedPlace: {
        name: '서울숲공원',
        address: '서울 성동구 뚝섬로 273',
        category: null,
        subwayLine: null,
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: null,
      },
    });
    expect(response).toEqual({
      spaceId: session.space.id,
      meetingId: 'meeting-1',
      meetingStatus: 'COLLECTING',
      completed: true,
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
        completedAt: '2026-12-07T05:10:00.000Z',
      },
      tastes: ['맛집', '카페', '야경'],
      tasteCompletedAt: '2026-12-07T05:10:00.000Z',
      proposedPlace: {
        candidateId: 'cand-1',
        name: '서울숲공원',
        category: null,
        address: '서울 성동구 뚝섬로 273',
        subwayLine: null,
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: null,
      },
      placeProposalSkipped: false,
      placeProposalCompletedAt: '2026-12-07T05:10:00.000Z',
      progress: {
        expectedMembers: 4,
        completedMembers: 1,
      },
    });
    expect('internalFlag' in response).toBe(false);
  });
});
