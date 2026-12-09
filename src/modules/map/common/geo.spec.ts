import { describe, expect, it } from 'vitest';
import { distanceMeters } from './geo.js';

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
