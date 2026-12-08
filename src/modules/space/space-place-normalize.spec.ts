import { describe, expect, it } from 'vitest';
import {
  areSamePlaceIdentity,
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
