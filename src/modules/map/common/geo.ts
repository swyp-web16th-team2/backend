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
