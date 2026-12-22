import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { MapController } from './map.controller.js';
import type { MapService } from './map.service.js';

const spaceId = '11111111-1111-4111-8111-111111111111';
const session: AuthenticatedSession = {
  sessionId: 'session-1',
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  expiresAt: new Date('2027-01-08T00:00:00.000Z'),
  profile: {
    id: 'profile-1',
    spaceId,
    nickname: '태일',
    photoUrl: null,
    isHost: false,
    joinedAt: new Date('2027-01-01T00:00:00.000Z'),
  },
  space: { id: spaceId, name: '돼지꿀꿀모여라' },
  latestMeeting: null,
};

describe('MapController', () => {
  it('다른 스페이스면 서비스 호출 없이 403 SPACE_ACCESS_DENIED', async () => {
    const getMap = vi.fn();
    const controller = new MapController({ getMap } as unknown as MapService);

    const err = await controller
      .getMap('22222222-2222-4222-8222-222222222222', session)
      .catch((error: unknown) => error);

    expect((err as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(getMap).not.toHaveBeenCalled();
  });

  it('결과를 명시적 DTO로 매핑한다 (Date → ISO, accId → id, 내부 필드 제외)', async () => {
    const getMap = vi.fn().mockResolvedValue({
      spaceId,
      meetingId: 'meeting-1',
      status: 'CONFIRMED',
      isHost: false,
      available: true,
      supported: true,
      center: {
        name: '서울숲',
        address: '주소',
        latitude: 37.5,
        longitude: 127,
      },
      congestion: {
        areaCode: 'POI101',
        areaName: '서울숲공원',
        distanceM: 15,
        level: 'NORMAL',
        message: null,
        populationMin: null,
        populationMax: null,
        measuredAt: new Date('2027-01-02T00:50:00.000Z'),
        isStale: true,
        internal: 'leak',
      },
      roadControl: {
        radiusM: 1000,
        hasControl: true,
        count: 1,
        checkedAt: new Date('2027-01-02T00:52:00.000Z'),
        isStale: false,
        items: [
          {
            accId: '981200',
            type: 'ACCIDENT',
            description: '추돌사고',
            roadName: '세종대로',
            startNodeName: '시청앞',
            endNodeName: '광화문',
            title: '추돌사고',
            place: null,
            control: null,
            latitude: 37.5,
            longitude: 127,
            distanceM: 300,
            startedAt: new Date('2027-01-02T00:30:00.000Z'),
            expectedClearAt: null,
            accType: 'A01',
          },
        ],
      },
    });
    const controller = new MapController({ getMap } as unknown as MapService);

    const result = await controller.getMap(spaceId, session);

    expect(getMap).toHaveBeenCalledWith(spaceId, false);
    expect(result.congestion).toEqual({
      areaCode: 'POI101',
      areaName: '서울숲공원',
      distanceM: 15,
      level: 'NORMAL',
      message: null,
      populationMin: null,
      populationMax: null,
      measuredAt: '2027-01-02T00:50:00.000Z',
      isStale: true,
    });
    expect(result.roadControl).toEqual({
      radiusM: 1000,
      hasControl: true,
      count: 1,
      checkedAt: '2027-01-02T00:52:00.000Z',
      isStale: false,
      items: [
        {
          id: '981200',
          type: 'ACCIDENT',
          description: '추돌사고',
          roadName: '세종대로',
          startNodeName: '시청앞',
          endNodeName: '광화문',
          title: '추돌사고',
          place: null,
          control: null,
          latitude: 37.5,
          longitude: 127,
          distanceM: 300,
          startedAt: '2027-01-02T00:30:00.000Z',
          expectedClearAt: null,
        },
      ],
    });
  });
});
