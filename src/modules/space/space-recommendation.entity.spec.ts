import {
  recommendationLimit,
  scoreMidpoints,
  type CatalogPlace,
} from './space-recommendation.entity.js';

const place = (id: string, latitude: number): CatalogPlace => ({
  id,
  latitude,
  longitude: 127,
  name: id,
  address: id,
  category: '지하철역',
  subwayLine: null,
});
const inputs = [
  { profileId: 'a', latitude: 37.4, longitude: 127, tastes: [] },
  { profileId: 'b', latitude: 37.6, longitude: 127, tastes: [] },
];

describe('중간 지점과 추천 상한', () => {
  it('역이 부족하면 탐색 반경을 확장하고 최장 거리가 짧은 역을 우선한다', () => {
    const central = place('central', 37.5);
    const expanded = place('expanded', 37.56);
    expect(
      scoreMidpoints(inputs, [expanded, central], [place('business', 37.5)]),
    ).toEqual([central, expanded]);
  });

  it('20km 안에 역이 없으면 실제 주변 장소를 대체 중간 지점으로 사용한다', () => {
    const business = place('business', 37.52);
    expect(scoreMidpoints(inputs, [place('far-away', 38)], [business])).toEqual(
      [business],
    );
  });

  it('완료자 3명과 4명 사이에 상한이 바뀐다', () => {
    expect(recommendationLimit(3)).toBe(3);
    expect(recommendationLimit(4)).toBe(2);
  });
});
