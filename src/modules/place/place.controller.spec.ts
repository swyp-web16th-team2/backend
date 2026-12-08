import { describe, expect, it, vi } from 'vitest';
import { PlaceController } from './place.controller.js';
import type { PlaceService } from './place.service.js';

describe('PlaceController', () => {
  it('searchPlaces는 서비스 결과를 명시적 응답 DTO로 매핑해 반환한다', async () => {
    const searchPlaces = vi.fn().mockResolvedValue({
      items: [
        {
          externalPlaceId: '26808998',
          name: '서울숲',
          address: '서울 성동구 뚝섬로 273',
          district: '성동구',
          category: '관광명소',
          subwayLine: null,
          latitude: 37.5444,
          longitude: 127.0374,
          extraInternalField: 'should-not-leak',
        },
      ],
      meta: {
        page: 1,
        size: 15,
        totalCount: 1,
        isEnd: true,
        extraMeta: 'should-not-leak',
      },
    });
    const service = { searchPlaces } as unknown as PlaceService;

    const controller = new PlaceController(service);
    const result = await controller.searchPlaces({
      q: '서울숲',
      page: 1,
      size: 15,
    });

    expect(searchPlaces).toHaveBeenCalledWith({
      q: '서울숲',
      page: 1,
      size: 15,
    });
    expect(result).toEqual({
      items: [
        {
          externalPlaceId: '26808998',
          name: '서울숲',
          address: '서울 성동구 뚝섬로 273',
          district: '성동구',
          category: '관광명소',
          subwayLine: null,
          latitude: 37.5444,
          longitude: 127.0374,
        },
      ],
      meta: {
        page: 1,
        size: 15,
        totalCount: 1,
        isEnd: true,
      },
    });
    expect(
      Object.keys(result.items[0] as unknown as Record<string, unknown>),
    ).toEqual([
      'externalPlaceId',
      'name',
      'address',
      'district',
      'category',
      'subwayLine',
      'latitude',
      'longitude',
    ]);
  });
});
