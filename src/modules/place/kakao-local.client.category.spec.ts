import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import { KakaoLocalClient } from './kakao-local.client.js';

const command = {
  categoryGroupCode: 'CE7' as const,
  latitude: 37.5444,
  longitude: 127.0374,
  radiusM: 800,
};

describe('KakaoLocalClient.searchByCategory', () => {
  it('카테고리 검색을 거리순·반경 조건으로 호출하고 주변 장소로 변환한다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meta: { total_count: 37, pageable_count: 37, is_end: false },
          documents: [
            {
              id: '1234567890',
              place_name: '삐앙 베이커리 카페',
              category_name: '음식점 > 카페 > 커피전문점',
              category_group_code: 'CE7',
              address_name: '서울 성동구 성수동1가 1',
              road_address_name: '서울 성동구 서울숲2길 32-14',
              phone: '02-1234-5678',
              place_url: 'http://place.map.kakao.com/1234567890',
              distance: '52',
              x: '127.0413',
              y: '37.5468',
            },
            {
              id: '222',
              place_name: '전화번호없는카페',
              category_name: '음식점 > 카페',
              road_address_name: '',
              address_name: '서울 성동구 성수동1가 2',
              phone: '',
              place_url: '',
              distance: '310.6',
              x: '127.04',
              y: '37.545',
            },
            {
              id: 'no-distance',
              place_name: '거리없음',
              address_name: '서울 성동구',
              x: '127.04',
              y: '37.545',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const result = await new KakaoLocalClient().searchByCategory(command, {
      apiKey: 'test-key',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      'https://dapi.kakao.com/v2/local/search/category.json',
    );
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      category_group_code: 'CE7',
      x: '127.0374',
      y: '37.5444',
      radius: '800',
      sort: 'distance',
      page: '1',
      size: '15',
    });
    expect(init.headers).toMatchObject({ Authorization: 'KakaoAK test-key' });

    expect(result.totalCount).toBe(37);
    expect(result.places).toEqual([
      {
        externalPlaceId: '1234567890',
        name: '삐앙 베이커리 카페',
        categoryGroupCode: 'CE7',
        categoryDetail: '카페',
        address: '서울 성동구 서울숲2길 32-14',
        phone: '02-1234-5678',
        latitude: 37.5468,
        longitude: 127.0413,
        distanceM: 52,
        kakaoPlaceUrl: 'http://place.map.kakao.com/1234567890',
      },
      {
        externalPlaceId: '222',
        name: '전화번호없는카페',
        categoryGroupCode: 'CE7',
        categoryDetail: '카페',
        address: '서울 성동구 성수동1가 2',
        phone: null,
        latitude: 37.545,
        longitude: 127.04,
        distanceM: 311,
        kakaoPlaceUrl: null,
      },
    ]);
  });

  it('카카오가 오류를 돌려주면 502 EXTERNAL_API_UNAVAILABLE을 던진다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{}', { status: 500 }));

    const err = await new KakaoLocalClient()
      .searchByCategory(command, {
        apiKey: 'test-key',
        fetchFn: fetchMock as unknown as typeof fetch,
      })
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'EXTERNAL_API_UNAVAILABLE',
    });
  });

  it('API 키가 없으면 503 KAKAO_REST_API_KEY_NOT_CONFIGURED를 던진다', async () => {
    const err = await new KakaoLocalClient()
      .searchByCategory(command, { apiKey: '' })
      .catch((error: unknown) => error);

    expect((err as AppException).getResponse()).toMatchObject({
      code: 'KAKAO_REST_API_KEY_NOT_CONFIGURED',
    });
  });
});
