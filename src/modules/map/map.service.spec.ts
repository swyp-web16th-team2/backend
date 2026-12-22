import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { CongestionService } from './congestion/congestion.service.js';
import type { MapMeetingSnapshot } from './map.entity.js';
import type { MapRepository } from './map.repository.js';
import {
  MapService,
  ROAD_CONTROL_FRESH_MS,
  ROAD_CONTROL_STALE_AFTER_MS,
} from './map.service.js';
import type { StoredRoadIncident } from './road-incident/road-incident.entity.js';
import type { RoadIncidentRepository } from './road-incident/road-incident.repository.js';

const spaceId = '11111111-1111-4111-8111-111111111111';
const now = new Date('2027-01-02T01:00:00.000Z');
const seoulForest = {
  name: '서울숲',
  address: '서울 성동구 뚝섬로 273',
  latitude: 37.5444,
  longitude: 127.0374,
};

function meeting(
  overrides: Partial<MapMeetingSnapshot> = {},
): MapMeetingSnapshot {
  return {
    meetingId: 'meeting-1',
    status: 'CONFIRMED',
    confirmedPlace: seoulForest,
    ...overrides,
  };
}

function incident(
  accId: string,
  latitude: number,
  longitude: number,
): StoredRoadIncident {
  return {
    accId,
    accType: 'A04',
    accDtype: '04B01',
    type: 'CONSTRUCTION',
    description: `${accId} 공사`,
    linkId: null,
    lat: latitude,
    lng: longitude,
    startedAt: new Date('2027-01-01T00:00:00.000Z'),
    expectedClearAt: null,
    lastSeenAt: new Date(now.getTime() - 5 * 60 * 1000),
  };
}

const congestion = {
  areaCode: 'POI101',
  areaName: '서울숲공원',
  distanceM: 15,
  level: 'NORMAL' as const,
  message: '보통',
  populationMin: 8000,
  populationMax: 10000,
  measuredAt: new Date('2027-01-02T00:50:00.000Z'),
  isStale: false,
};

function setup(options: {
  meeting?: MapMeetingSnapshot | null;
  latestSeenAt?: Date | null;
  incidents?: StoredRoadIncident[];
}) {
  const findCurrentMeeting = vi
    .fn()
    .mockResolvedValue(
      options.meeting === undefined ? meeting() : options.meeting,
    );
  const getNearby = vi.fn().mockResolvedValue(congestion);
  const findLatestSeenAt = vi
    .fn()
    .mockResolvedValue(
      options.latestSeenAt === undefined
        ? new Date(now.getTime() - 5 * 60 * 1000)
        : options.latestSeenAt,
    );
  const findActiveInBox = vi.fn().mockResolvedValue(options.incidents ?? []);
  const service = new MapService(
    { findCurrentMeeting } as unknown as MapRepository,
    { getNearby } as unknown as CongestionService,
    { findLatestSeenAt, findActiveInBox } as unknown as RoadIncidentRepository,
  );
  return { service, getNearby, findLatestSeenAt, findActiveInBox };
}

describe('MapService.getMap', () => {
  it('확정된 서울 장소면 혼잡도와 반경 1km 안 통제를 가까운 순으로 돌려준다', async () => {
    const { service, getNearby } = setup({
      incidents: [
        incident('far', 37.5444, 127.0574), // 약 1.76km 동쪽 → 제외
        incident('mid', 37.548, 127.0374), // 약 400m 북쪽
        incident('near', 37.5454, 127.0374), // 약 110m 북쪽
      ],
    });

    const result = await service.getMap(spaceId, false, now);

    expect(getNearby).toHaveBeenCalledWith(seoulForest, now);
    expect(result).toMatchObject({
      spaceId,
      meetingId: 'meeting-1',
      status: 'CONFIRMED',
      isHost: false,
      available: true,
      supported: true,
      center: seoulForest,
      congestion,
    });
    expect(result.roadControl).toMatchObject({
      radiusM: 1000,
      hasControl: true,
      count: 2,
    });
    expect(result.roadControl?.items.map((item) => item.accId)).toEqual([
      'near',
      'mid',
    ]);
    expect(result.roadControl?.items[0].distanceM).toBeLessThan(150);
  });

  it('반경 안에 통제가 없으면 hasControl=false (정보 없음이 아니라 통제 없음)', async () => {
    const { service } = setup({ incidents: [] });

    expect(
      (await service.getMap(spaceId, true, now)).roadControl,
    ).toMatchObject({ hasControl: false, count: 0, items: [] });
  });

  it('최근 수집이면 isStale=false이고, 마지막 수집에서 본 통제만 조회한다', async () => {
    const checkedAt = new Date(now.getTime() - 5 * 60 * 1000);
    const { service, findActiveInBox } = setup({ latestSeenAt: checkedAt });

    const result = await service.getMap(spaceId, true, now);

    expect(result.roadControl?.isStale).toBe(false);
    // 해제 판단 기준은 지금이 아니라 마지막 수집 시각(1분 여유)
    expect(findActiveInBox).toHaveBeenCalledWith(
      expect.anything(),
      now,
      new Date(checkedAt.getTime() - 60 * 1000),
    );
  });

  it('수집이 15분 넘게 멈췄으면 마지막 수집 목록을 isStale=true로 보여준다', async () => {
    const { service } = setup({
      latestSeenAt: new Date(
        now.getTime() - ROAD_CONTROL_STALE_AFTER_MS - 1000,
      ),
      incidents: [incident('near', 37.5454, 127.0374)],
    });

    const result = await service.getMap(spaceId, true, now);

    expect(result.roadControl).toMatchObject({
      isStale: true,
      hasControl: true,
      count: 1,
    });
  });

  it('도로통제 수집이 1시간 넘게 멈췄으면 roadControl은 null(정보 없음)', async () => {
    const { service, findActiveInBox } = setup({
      latestSeenAt: new Date(now.getTime() - ROAD_CONTROL_FRESH_MS - 1000),
    });

    const result = await service.getMap(spaceId, true, now);

    expect(result.roadControl).toBeNull();
    expect(findActiveInBox).not.toHaveBeenCalled();
    expect(result.congestion).toEqual(congestion);
  });

  it('혼잡도 조회가 실패해도 도로통제는 보여준다', async () => {
    const { service, getNearby } = setup({});
    getNearby.mockRejectedValueOnce(new Error('down'));

    const result = await service.getMap(spaceId, true, now);

    expect(result.congestion).toBeNull();
    expect(result.roadControl).not.toBeNull();
  });

  it.each(['COLLECTING', 'VOTING', 'VOTE_CLOSED', 'ENDED'] as const)(
    '%s 상태면 available=false와 상태·모임장 여부만 준다',
    async (status) => {
      const { service, getNearby } = setup({ meeting: meeting({ status }) });

      const result = await service.getMap(spaceId, true, now);

      expect(result).toEqual({
        spaceId,
        meetingId: 'meeting-1',
        status,
        isHost: true,
        available: false,
        supported: false,
        center: null,
        congestion: null,
        roadControl: null,
      });
      expect(getNearby).not.toHaveBeenCalled();
    },
  );

  it('확정 장소가 서울 밖이면 supported=false이고 외부 데이터를 조회하지 않는다', async () => {
    const songdo = {
      ...seoulForest,
      name: '송도',
      latitude: 37.3925,
      longitude: 126.6392,
    };
    const { service, getNearby, findLatestSeenAt } = setup({
      meeting: meeting({ confirmedPlace: songdo }),
    });

    const result = await service.getMap(spaceId, true, now);

    expect(result).toMatchObject({
      available: true,
      supported: false,
      center: songdo,
      congestion: null,
      roadControl: null,
    });
    expect(getNearby).not.toHaveBeenCalled();
    expect(findLatestSeenAt).not.toHaveBeenCalled();
  });

  it('모임이 없으면 404 MEETING_NOT_FOUND', async () => {
    const { service } = setup({ meeting: null });

    const err = await service
      .getMap(spaceId, true, now)
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });
});
