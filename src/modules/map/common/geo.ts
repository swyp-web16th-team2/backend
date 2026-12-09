// 지도 탭에서 쓰는 거리 계산. 서울 안의 짧은 거리라 구면 하버사인 공식이면 충분하다.

const EARTH_RADIUS_M = 6_371_000;

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

function toRadians(degree: number): number {
  return (degree * Math.PI) / 180;
}

/** 두 좌표 사이의 직선거리(m). */
export function distanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 서울시를 감싸는 사각형 범위. 혼잡도·도로통제는 서울 데이터만 있어서
 * 확정 장소가 이 밖이면 지도 데이터를 제공하지 않는다(주변 추천 API와 같은 기준).
 */
export const SEOUL_BOUNDS = {
  minLatitude: 37.41,
  maxLatitude: 37.72,
  minLongitude: 126.73,
  maxLongitude: 127.27,
} as const;

export function isInSeoul(point: LatLngPoint): boolean {
  return (
    point.latitude >= SEOUL_BOUNDS.minLatitude &&
    point.latitude <= SEOUL_BOUNDS.maxLatitude &&
    point.longitude >= SEOUL_BOUNDS.minLongitude &&
    point.longitude <= SEOUL_BOUNDS.maxLongitude
  );
}

export interface LatLngBox {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
}

/**
 * 기준 좌표에서 반경 radiusM을 넉넉히 감싸는 사각형. DB에서 후보를 먼저 거르는 용도이고,
 * 정확한 반경 판정은 distanceMeters로 다시 한다.
 */
export function boundingBox(point: LatLngPoint, radiusM: number): LatLngBox {
  const latDelta = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const lngDelta =
    latDelta / Math.max(Math.cos(toRadians(point.latitude)), 0.01);
  return {
    minLatitude: point.latitude - latDelta,
    maxLatitude: point.latitude + latDelta,
    minLongitude: point.longitude - lngDelta,
    maxLongitude: point.longitude + lngDelta,
  };
}
