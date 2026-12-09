import { tmToWgs84 } from './tm-coordinate.js';

describe('tmToWgs84', () => {
  it('서울시청 TM 좌표를 위경도로 바꾼다', () => {
    const result = tmToWgs84(198047.53, 451862.83);

    expect(result).not.toBeNull();
    expect(result!.lat).toBeCloseTo(37.5663, 4);
    expect(result!.lng).toBeCloseTo(126.9779, 4);
  });

  it('강남역 TM 좌표를 위경도로 바꾼다', () => {
    const result = tmToWgs84(202440.61, 444271.41);

    expect(result!.lat).toBeCloseTo(37.4979, 4);
    expect(result!.lng).toBeCloseTo(127.0276, 4);
  });

  it.each([
    [0, 0],
    [Number.NaN, 451862],
    [-1, 451862],
  ])('좌표가 비었거나 음수면 null (%s, %s)', (x, y) => {
    expect(tmToWgs84(x, y)).toBeNull();
  });

  it('변환 결과가 한반도 범위를 벗어나면 null', () => {
    expect(tmToWgs84(9_000_000, 9_000_000)).toBeNull();
  });
});
