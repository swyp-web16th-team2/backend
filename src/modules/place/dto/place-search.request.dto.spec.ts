import { describe, expect, it } from 'vitest';
import { placeSearchQuerySchema } from './place-search.request.dto.js';

describe('placeSearchQuerySchema', () => {
  it('유효한 검색어와 기본 page/size를 파싱하고 공백을 trim한다', () => {
    expect(placeSearchQuerySchema.parse({ q: '  서울숲  ' })).toEqual({
      q: '서울숲',
      page: 1,
      size: 15,
    });

    expect(
      placeSearchQuerySchema.parse({ q: '강남역', page: '2', size: '10' }),
    ).toEqual({
      q: '강남역',
      page: 2,
      size: 10,
    });
  });

  it('빈 검색어나 범위 밖 page/size는 거부한다', () => {
    expect(() => placeSearchQuerySchema.parse({ q: '   ' })).toThrow();
    expect(() => placeSearchQuerySchema.parse({})).toThrow();
    expect(() =>
      placeSearchQuerySchema.parse({ q: 'a'.repeat(101) }),
    ).toThrow();
    expect(() =>
      placeSearchQuerySchema.parse({ q: '강남', page: '0' }),
    ).toThrow();
    expect(() =>
      placeSearchQuerySchema.parse({ q: '강남', page: '46' }),
    ).toThrow();
    expect(() =>
      placeSearchQuerySchema.parse({ q: '강남', size: '16' }),
    ).toThrow();
  });
});
