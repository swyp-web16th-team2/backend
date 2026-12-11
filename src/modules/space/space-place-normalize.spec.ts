import { describe, expect, it } from 'vitest';
import {
  areSamePlaceIdentity,
  candidateDisplayAddress,
  normalizePlaceText,
} from './space-place-normalize.js';

describe('space-place-normalize', () => {
  it('앞뒤 및 중간 공백과 영문 대소문자를 정규화한다', () => {
    expect(normalizePlaceText('  서울숲 공원  ')).toBe('서울숲공원');
    expect(normalizePlaceText('강남 MICE 관광특구')).toBe('강남mice관광특구');
    expect(normalizePlaceText('서울  성동구\t뚝섬로 273')).toBe(
      '서울성동구뚝섬로273',
    );
  });

  it('이름과 주소가 정규화 후 모두 일치할 때만 동일 장소로 판단한다', () => {
    expect(
      areSamePlaceIdentity(
        { name: '서울숲 공원', address: '서울 성동구 뚝섬로 273' },
        { name: '서울숲공원', address: '서울성동구뚝섬로273' },
      ),
    ).toBe(true);

    expect(
      areSamePlaceIdentity(
        { name: '스타벅스 강남점', address: '서울 강남구 강남대로 390' },
        { name: '스타벅스 강남점', address: '서울 강남구 테헤란로 100' },
      ),
    ).toBe(false);

    expect(
      areSamePlaceIdentity(
        { name: '서울숲공원', address: '서울 성동구 뚝섬로 273' },
        { name: '언더스탠드에비뉴', address: '서울 성동구 뚝섬로 273' },
      ),
    ).toBe(false);
  });
});

describe('후보 표시용 주소', () => {
  it.each([
    ['서울 성동구 성수동1가 685', '성동구 성수동1가'],
    [
      '서울특별시 용산구 한강대로62길 18 (한강로1가, 건물명)',
      '용산구 한강로1가',
    ],
    ['경기 성남시 분당구 판교동 123', '성남시 분당구 판교동'],
    ['서초구 잠원동 65', '서초구 잠원동'],
    ['서울 강남구 강남대로 396', '서울 강남구 강남대로 396'],
    [
      '서울 강남구 강남대로 396 (테스트빌딩)',
      '서울 강남구 강남대로 396 (테스트빌딩)',
    ],
    ['', ''],
  ])('%s에서 표시용 주소를 추출한다', (address, expected) => {
    expect(
      candidateDisplayAddress({
        address,
        name: '카페',
        category: '카페',
        externalPlaceId: null,
      }),
    ).toBe(expected);
  });
  it.each([
    ['망원역 6호선', '지하철역', null],
    ['망원역 6호선', null, null],
    ['망원', null, 'public-station:test'],
  ])(
    '역 후보 %s는 동 정보가 있어도 전체 주소를 유지한다',
    (name, category, externalPlaceId) => {
      const address = '서울 마포구 망원동 123';
      expect(
        candidateDisplayAddress({ address, name, category, externalPlaceId }),
      ).toBe(address);
    },
  );

  it('역이 아닌 카테고리가 있으면 이름만으로 역으로 분류하지 않는다', () => {
    expect(
      candidateDisplayAddress({
        name: '카페 망원역',
        category: '카페',
        externalPlaceId: null,
        address: '서울 마포구 망원동 123',
      }),
    ).toBe('마포구 망원동');
  });
});
