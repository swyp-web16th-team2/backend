import { describe, expect, it, vi } from 'vitest';
import { PlaceController } from './place.controller.js';
import type { PlaceService } from './place.service.js';

describe('PlaceController.searchNearby', () => {
  it('쿼리를 서비스 명령으로 바꾸고 결과를 명시적 응답 DTO로 매핑한다', async () => {
    const item = {
      externalPlaceId: '1234567890',
      name: '삐앙 베이커리 카페',
      category: 'CAFE',
      categoryDetail: '카페',
      address: '서울 성동구 서울숲2길 32-14',
      phone: '02-1234-5678',
      latitude: 37.5468,
      longitude: 127.0413,
      distanceM: 52,
      walkMinutes: 2,
      kakaoPlaceUrl: 'http://place.map.kakao.com/1234567890',
    };
    const searchNearby = vi.fn().mockResolvedValue({
      radiusM: 800,
      totalCount: 42,
      items: [{ ...item, internalOnly: 'should-not-leak' }],
      extra: 'should-not-leak',
    });
    const controller = new PlaceController({
      searchNearby,
    } as unknown as PlaceService);

    const result = await controller.searchNearby({
      lat: 37.5444,
      lng: 127.0374,
      category: 'CAFE',
    });

    expect(searchNearby).toHaveBeenCalledWith({
      latitude: 37.5444,
      longitude: 127.0374,
      category: 'CAFE',
    });
    expect(result).toEqual({ radiusM: 800, totalCount: 42, items: [item] });
  });
});
