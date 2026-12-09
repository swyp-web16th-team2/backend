import { describe, expect, it } from 'vitest';
import { nearbyPlacesQuerySchema } from './nearby-places.request.dto.js';

describe('nearbyPlacesQuerySchema', () => {
  it('문자열 좌표를 숫자로 바꾸고 카테고리 기본값은 ALL', () => {
    expect(
      nearbyPlacesQuerySchema.parse({ lat: '37.5444', lng: '127.0374' }),
    ).toEqual({ lat: 37.5444, lng: 127.0374, category: 'ALL' });
  });

  it.each(['FOOD', 'CAFE', 'PLAY'])('카테고리 %s를 허용한다', (category) => {
    expect(
      nearbyPlacesQuerySchema.parse({
        lat: '37.5444',
        lng: '127.0374',
        category,
      }).category,
    ).toBe(category);
  });

  it.each([
    [{ lng: '127.0374' }, 'lat'],
    [{ lat: '35.1796', lng: '129.0756' }, 'lat'],
    [{ lat: '37.5444', lng: '128.5' }, 'lng'],
    [{ lat: '37.5444', lng: '127.0374', category: 'BAR' }, 'category'],
  ])('잘못된 입력 %j는 %s에서 실패한다', (input, field) => {
    const result = nearbyPlacesQuerySchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });
});
