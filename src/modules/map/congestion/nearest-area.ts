import { distanceMeters, type LatLngPoint } from '../common/geo.js';
import type { SeoulAreaSeed } from './seoul-areas.data.js';

/**
 * 확정 장소에서 이 거리보다 먼 혼잡도 장소는 쓰지 않는다.
 * 너무 먼 장소의 혼잡도를 보여주면 오히려 잘못된 정보가 되기 때문이다.
 */
export const MAX_AREA_DISTANCE_M = 2_000;

export interface NearestArea {
  area: SeoulAreaSeed;
  distanceM: number;
}

/** 기준 좌표와 가장 가까운 혼잡도 장소. 2km 안에 없으면 null. */
export function findNearestArea(
  point: LatLngPoint,
  areas: readonly SeoulAreaSeed[],
): NearestArea | null {
  let nearest: NearestArea | null = null;
  for (const area of areas) {
    const distanceM = distanceMeters(point, area);
    if (!nearest || distanceM < nearest.distanceM) {
      nearest = { area, distanceM };
    }
  }
  if (!nearest || nearest.distanceM > MAX_AREA_DISTANCE_M) {
    return null;
  }
  return { area: nearest.area, distanceM: Math.round(nearest.distanceM) };
}
