import { describe, expect, it } from 'vitest';
import { findNearestArea } from './nearest-area.js';
import { SEOUL_AREAS } from './seoul-areas.data.js';

describe('findNearestArea', () => {
  it('서울숲 확정 장소는 서울숲공원(POI101)과 매칭된다', () => {
    const result = findNearestArea(
      { latitude: 37.5444, longitude: 127.0374 },
      SEOUL_AREAS,
    );
    expect(result?.area.code).toBe('POI101');
    expect(result?.distanceM).toBeLessThan(200);
  });

  it('강남역 근처는 강남역(POI014)과 매칭된다', () => {
    expect(
      findNearestArea({ latitude: 37.4979, longitude: 127.0276 }, SEOUL_AREAS)
        ?.area.code,
    ).toBe('POI014');
  });

  it('2km 안에 혼잡도 장소가 없으면 null', () => {
    // 인천 송도 (서울 밖)
    expect(
      findNearestArea({ latitude: 37.3925, longitude: 126.6392 }, SEOUL_AREAS),
    ).toBeNull();
  });
});

describe('SEOUL_AREAS 데이터', () => {
  it('코드가 중복되지 않고 모든 좌표가 서울 범위 안에 있다', () => {
    const codes = SEOUL_AREAS.map((area) => area.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const area of SEOUL_AREAS) {
      expect(area.latitude).toBeGreaterThan(37.41);
      expect(area.latitude).toBeLessThan(37.72);
      expect(area.longitude).toBeGreaterThan(126.73);
      expect(area.longitude).toBeLessThan(127.27);
    }
  });
});
