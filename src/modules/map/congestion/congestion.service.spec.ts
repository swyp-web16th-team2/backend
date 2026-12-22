import { describe, expect, it, vi } from 'vitest';
import type { AreaCongestionRepository } from './area-congestion.repository.js';
import type { CitydataClient } from './citydata.client.js';
import { citydataBody } from './citydata.fixture.js';
import type { StoredAreaCongestion } from './congestion.entity.js';
import {
  CONGESTION_FRESH_MS,
  CONGESTION_STALE_FALLBACK_MS,
  CongestionService,
} from './congestion.service.js';

// 광화문광장 바로 앞 → 가장 가까운 장소는 광화문광장(POI088)
const point = { latitude: 37.5726, longitude: 126.9769 };
const now = new Date('2026-12-09T02:00:00.000Z');

function stored(collectedAgoMs: number): StoredAreaCongestion {
  return {
    areaCode: 'POI088',
    level: 'CROWDED',
    message: '이전 기록',
    populationMin: 1000,
    populationMax: 2000,
    measuredAt: new Date(now.getTime() - collectedAgoMs - 5 * 60 * 1000),
    collectedAt: new Date(now.getTime() - collectedAgoMs),
  };
}

function setup(latest: StoredAreaCongestion | null) {
  const findLatest = vi.fn().mockResolvedValue(latest);
  const save = vi.fn(async (reading, collectedAt) => ({
    ...reading,
    collectedAt,
  }));
  const deleteMeasuredBefore = vi.fn().mockResolvedValue(0);
  const fetchArea = vi
    .fn()
    .mockResolvedValue(citydataBody({ AREA_CD: 'POI088' }));
  const service = new CongestionService(
    {
      findLatest,
      save,
      deleteMeasuredBefore,
    } as unknown as AreaCongestionRepository,
    { fetchArea } as unknown as CitydataClient,
  );
  return { service, findLatest, save, fetchArea };
}

describe('CongestionService.getNearby', () => {
  it('10분 안에 가져온 기록이 있으면 서울시를 부르지 않고 그대로 쓴다', async () => {
    const { service, fetchArea } = setup(stored(CONGESTION_FRESH_MS - 1000));

    const result = await service.getNearby(point, now);

    expect(fetchArea).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      areaCode: 'POI088',
      areaName: '광화문광장',
      level: 'CROWDED',
      isStale: false,
    });
    expect(result?.distanceM).toBeLessThan(100);
  });

  it('기록이 없거나 오래됐으면 서울시에서 새로 가져와 저장한다', async () => {
    const { service, fetchArea, save } = setup(
      stored(CONGESTION_FRESH_MS + 1000),
    );

    const result = await service.getNearby(point, now);

    expect(fetchArea).toHaveBeenCalledWith('POI088');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ areaCode: 'POI088', level: 'NORMAL' }),
      now,
    );
    expect(result).toMatchObject({
      level: 'NORMAL',
      populationMin: 44000,
      measuredAt: new Date('2026-12-09T01:50:00.000Z'),
      isStale: false,
    });
  });

  it('서울시 호출이 실패하면 1시간 안의 이전 기록을 isStale=true로 대신 쓴다', async () => {
    const { service, fetchArea } = setup(stored(30 * 60 * 1000));
    fetchArea.mockRejectedValueOnce(new Error('down'));

    const result = await service.getNearby(point, now);
    expect(result?.message).toBe('이전 기록');
    expect(result?.isStale).toBe(true);
  });

  it('서울시 호출이 실패하고 이전 기록도 1시간이 넘었으면 null', async () => {
    const { service, fetchArea } = setup(
      stored(CONGESTION_STALE_FALLBACK_MS + 1000),
    );
    fetchArea.mockRejectedValueOnce(new Error('down'));

    expect(await service.getNearby(point, now)).toBeNull();
  });

  it('2km 안에 혼잡도 장소가 없으면 DB도 서울시도 부르지 않고 null', async () => {
    const { service, findLatest, fetchArea } = setup(null);

    expect(
      await service.getNearby({ latitude: 37.3925, longitude: 126.6392 }, now),
    ).toBeNull();
    expect(findLatest).not.toHaveBeenCalled();
    expect(fetchArea).not.toHaveBeenCalled();
  });
});
