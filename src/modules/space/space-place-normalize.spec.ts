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
    ['경기 성남시 분당구 판교동 123', '분당구 판교동'],
    ['서초구 잠원동 65', '서초구 잠원동'],
    ['서울 마포구 독막로 지하85(상수동)', '마포구 상수동'],
    ['서울 강남구 강남대로 396', null],
    ['서울 강남구 강남대로 396 (테스트빌딩)', null],
    ['서울 노원구 상계1동', null],
    ['경기 광주시 태전동 1', null],
    ['', null],
  ])('%s에서 구·법정동을 추출한다', (address, expected) => {
    expect(candidateDisplayAddress(address)).toBe(expected);
  });
});
