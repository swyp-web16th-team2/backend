import {
  candidateSubwayLines,
  withGtxASubwayLine,
  distanceKm,
  rankNearby,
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

describe('주변 장소 밀집도', () => {
  it('날짜 변경선 양쪽의 가까운 장소도 이웃으로 센다', () => {
    const midpoint = { ...place('midpoint', 0), longitude: 179.999 };
    const east = { ...place('east', 0), longitude: -179.999 };
    const { ranked } = rankNearby(midpoint, [midpoint, east], inputs);
    expect(ranked).toMatchObject([
      { place: east, densityScore: Math.log1p(1) },
    ]);
  });

  it('위도 구간 경계에서도 전체 거리 계산과 같은 밀집도와 순서를 반환한다', () => {
    const midpoint = place('midpoint', 37.505);
    const businesses = [
      midpoint,
      place('south', 37.5006),
      place('north', 37.5094),
      place('north-next-bucket', 37.5101),
      { ...place('east', 37.505), longitude: 127.006 },
      { ...place('west', 37.505), longitude: 126.994 },
      place('outside', 37.56),
      place('south', 37.502),
    ];
    const nearby = businesses.filter((item) => distanceKm(midpoint, item) <= 5);
    const expected = nearby
      .filter((item) => item.id !== midpoint.id)
      .map((item) => ({
        place: item,
        distance: distanceKm(midpoint, item),
        densityScore: Math.log1p(
          nearby.filter(
            (other) => other.id !== item.id && distanceKm(item, other) <= 0.5,
          ).length,
        ),
      }))
      .sort(
        (a, b) =>
          b.densityScore - a.densityScore ||
          a.distance - b.distance ||
          a.place.id.localeCompare(b.place.id),
      );

    const { ranked } = rankNearby(midpoint, businesses, inputs);
    expect(
      ranked.map(({ place, distance, densityScore }) => ({
        place,
        distance,
        densityScore,
      })),
    ).toEqual(expected);
  });
});

describe('후보 장소 지하철 노선', () => {
  const station = (latitude: number, subwayLine: string) => ({
    latitude,
    longitude: 127,
    subwayLine,
  });

  it('기존 노선 이후 가까운 역 순서로 중복 없이 최대 네 개를 제공한다', () => {
    expect(
      candidateSubwayLines(station(37.5, '2호선, 서울 도시철도 9호선'), [
        station(37.51, '5호선'),
        station(37.506, '4호선, 6호선'),
        station(37.501, '2호선, 수도권 도시철도 9호선, 경의중앙선'),
      ]),
    ).toEqual(['2호선', '9호선', '경의중앙선', '4호선']);
  });

  it('기존 값이 역 이름이어도 인근 역의 노선을 사용한다', () => {
    expect(
      candidateSubwayLines(station(37.5, '서울역'), [
        station(37.501, '인천국제공항선, 4호선'),
      ]),
    ).toEqual(['공항철도', '4호선']);
  });

  it('1.5km 이내 노선까지 포함하고 그 바깥 노선은 제외한다', () => {
    expect(
      candidateSubwayLines(station(37.5, ''), [
        station(37.512, '8호선'),
        station(37.514, '7호선'),
      ]),
    ).toEqual(['8호선']);
  });

  it('반경 내 노선이 없으면 노선이 있는 가장 가까운 역에서 하나만 반환한다', () => {
    expect(
      candidateSubwayLines(station(37.5, ''), [
        station(37.501, '역이름역'),
        station(37.53, '5호선'),
        station(37.52, '분당선, 3호선'),
      ]),
    ).toEqual(['수인분당선']);
    expect(candidateSubwayLines(station(37.5, ''))).toEqual([]);
    expect(
      candidateSubwayLines(station(37.5, '9호선'), [station(37.52, '5호선')]),
    ).toEqual(['9호선']);
  });

  it('수인분당선 표기를 통일하고 서울 GTX-A 영업역의 노선을 표시한다', () => {
    expect(
      candidateSubwayLines(station(37.5, '분당선, 수인·분당선, 수인분당선')),
    ).toEqual(['수인분당선']);

    const interchange = {
      ...place('public-station:suseo', 37.5),
      name: '수서',
      subwayLine: '3호선, 분당선',
    };
    expect(
      candidateSubwayLines(station(37.5, ''), [
        withGtxASubwayLine(interchange),
      ]),
    ).toEqual(['3호선', '수인분당선', 'GTX-A']);
    const samsung = { ...interchange, name: '삼성' };
    expect(withGtxASubwayLine(samsung)).toEqual(samsung);
  });
});

describe('취향 카테고리 매칭', () => {
  it('서울 카탈로그의 주요 업종을 누락 없이 매칭하고 소매업·할인점은 음식/주류 취향에서 제외한다', () => {
    const midpoint = place('midpoint', 37.5);
    const biz = (id: string, category: string): CatalogPlace => ({
      ...place(id, 37.501),
      category,
    });
    const tasteInputs = [
      {
        profileId: 'a',
        latitude: 37.49,
        longitude: 127,
        tastes: ['맛집', '술집', '디저트', '쇼핑'],
      },
      {
        profileId: 'b',
        latitude: 37.51,
        longitude: 127,
        tastes: ['맛집', '술집', '디저트', '쇼핑'],
      },
    ];
    const { ranked } = rankNearby(
      midpoint,
      [
        biz('baekban', '백반/한정식'),
        biz('pork', '돼지고기 구이/찜'),
        biz('chicken', '치킨'),
        biz('pizza', '피자'),
        biz('chinese', '중국집'),
        biz('beer', '생맥주 전문'),
        biz('tteok', '떡/한과'),
        biz('clothes', '여성 의류 소매업'),
        biz('liquor-retail', '주류 소매업'),
        biz('icecream-discount', '아이스크림 할인점'),
        biz('pharmacy', '약국'),
      ],
      tasteInputs,
    );
    const byId = new Map(ranked.map((item) => [item.place.id, item]));
    expect(byId.get('baekban')?.matchedTastes).toEqual(['맛집']);
    expect(byId.get('pork')?.matchedTastes).toEqual(['맛집']);
    expect(byId.get('chicken')?.matchedTastes).toEqual(['맛집']);
    expect(byId.get('pizza')?.matchedTastes).toEqual(['맛집']);
    expect(byId.get('chinese')?.matchedTastes).toEqual(['맛집']);
    expect(byId.get('beer')?.matchedTastes).toEqual(['술집']);
    expect(byId.get('tteok')?.matchedTastes).toEqual(['디저트']);
    expect(byId.get('clothes')?.matchedTastes).toEqual(['쇼핑']);
    expect(byId.has('liquor-retail')).toBe(false);
    expect(byId.has('icecream-discount')).toBe(false);
    expect(byId.has('pharmacy')).toBe(false);
  });

  it('배지로 분류되지 않는 업종은 추천에서 빼되 밀집도에는 포함한다', () => {
    const midpoint = place('midpoint', 37.5);
    const cafe = { ...place('cafe', 37.501), category: '카페' };
    const { ranked } = rankNearby(
      midpoint,
      [
        cafe,
        { ...place('pharmacy', 37.5), category: '약국' },
        { ...place('clothes', 37.5), category: '여성 의류 소매업' },
      ],
      inputs,
    );
    expect(ranked).toMatchObject([
      { place: cafe, densityScore: Math.log1p(2) },
    ]);
  });
});
