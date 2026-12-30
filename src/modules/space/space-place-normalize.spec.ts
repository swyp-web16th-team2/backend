import { describe, expect, it } from 'vitest';
import {
  areSamePlaceIdentity,
  candidateCategoryGroup,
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

describe('후보 배지용 카테고리 그룹', () => {
  it.each([
    ['지하철역', 'STATION'],
    ['지하철,전철', 'STATION'],
    ['요리 주점', 'BAR'],
    ['생맥주 전문', 'BAR'],
    ['일반 유흥 주점', 'BAR'],
    ['음식점 > 술집', 'BAR'],
    ['카페', 'CAFE'],
    ['빵/도넛', 'CAFE'],
    ['떡/한과', 'CAFE'],
    ['아이스크림/빙수', 'CAFE'],
    ['백반/한정식', 'FOOD'],
    ['김밥/만두/분식', 'FOOD'],
    ['돼지고기 구이/찜', 'FOOD'],
    ['경양식', 'FOOD'],
    ['일식 회/초밥', 'FOOD'],
    ['치킨', 'FOOD'],
    ['중국집', 'FOOD'],
    ['피자', 'FOOD'],
    ['음식점', 'FOOD'],
    ['서점', 'PLAY'],
    ['공원', 'PLAY'],
    ['전시', 'PLAY'],
    ['관광명소', 'PLAY'],
    ['주류 소매업', null],
    ['아이스크림 할인점', null],
    ['반찬/식료품 소매업', null],
    ['편의점', null],
    ['약국', null],
    ['주유소', null],
    ['', null],
    [null, null],
  ])('%s를 %s로 분류한다', (category, expected) => {
    expect(candidateCategoryGroup(category)).toBe(expected);
  });
});
