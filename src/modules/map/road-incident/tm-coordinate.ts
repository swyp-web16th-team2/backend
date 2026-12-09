import proj4 from 'proj4';

// TOPIS AccInfo의 grs80tm_x, grs80tm_y는 GRS80 타원체 중부원점 TM 좌표(EPSG:5181)다.
// 원점: 위도 38도, 경도 127도 / 가산값: X 200,000m, Y 500,000m.
// 서울 안의 값은 대략 x 18~21만, y 44~46만 범위로 들어온다.
const EPSG_5181 =
  '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs';
const WGS84 = 'EPSG:4326';

// 변환 결과가 이 범위를 벗어나면 좌표가 잘못 들어온 것으로 본다(한반도 남쪽 대략 범위).
const KOREA_BOUNDS = { minLat: 33, maxLat: 39, minLng: 124, maxLng: 132 };

export interface LatLng {
  lat: number;
  lng: number;
}

/** GRS80 TM(EPSG:5181) 좌표를 위경도로 바꾼다. 값이 이상하면 null. */
export function tmToWgs84(x: number, y: number): LatLng | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) {
    return null;
  }

  const [lng, lat] = proj4(EPSG_5181, WGS84, [x, y]);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < KOREA_BOUNDS.minLat ||
    lat > KOREA_BOUNDS.maxLat ||
    lng < KOREA_BOUNDS.minLng ||
    lng > KOREA_BOUNDS.maxLng
  ) {
    return null;
  }

  return { lat, lng };
}
