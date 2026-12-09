import { describe, expect, it } from 'vitest';
import { boundingBox, distanceMeters, isInSeoul } from './geo.js';

describe('distanceMeters', () => {
  it('같은 좌표는 0m', () => {
    const point = { latitude: 37.5444, longitude: 127.0374 };
    expect(distanceMeters(point, point)).toBe(0);
  });

  it('서울시청과 광화문광장 사이는 약 700m', () => {
    const cityHall = { latitude: 37.5663, longitude: 126.9779 };
    const gwanghwamun = { latitude: 37.572603, longitude: 126.976916 };
    const distance = distanceMeters(cityHall, gwanghwamun);
    expect(distance).toBeGreaterThan(650);
    expect(distance).toBeLessThan(750);
  });
});

describe('isInSeoul', () => {
  it('서울숲은 서울 안, 인천 송도는 밖', () => {
    expect(isInSeoul({ latitude: 37.5444, longitude: 127.0374 })).toBe(true);
    expect(isInSeoul({ latitude: 37.3925, longitude: 126.6392 })).toBe(false);
  });
});

describe('boundingBox', () => {
  it('반경 1km 사각형은 위·옆 방향으로 약 1km씩 벌어진다', () => {
    const center = { latitude: 37.5444, longitude: 127.0374 };
    const box = boundingBox(center, 1000);

    expect(
      distanceMeters(center, {
        latitude: box.maxLatitude,
        longitude: center.longitude,
      }),
    ).toBeCloseTo(1000, -1);
    expect(
      distanceMeters(center, {
        latitude: center.latitude,
        longitude: box.maxLongitude,
      }),
    ).toBeCloseTo(1000, -1);
  });
});
