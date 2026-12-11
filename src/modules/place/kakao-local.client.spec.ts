import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import { KakaoLocalClient } from './kakao-local.client.js';

describe('KakaoLocalClient', () => {
  it('KAKAO_REST_API_KEY가 없으면 503 KAKAO_REST_API_KEY_NOT_CONFIGURED 예외를 던진다', async () => {
    const client = new KakaoLocalClient();

    const err = await client
      .searchByKeyword({ q: '서울숲', page: 1, size: 15 }, { apiKey: '' })
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'KAKAO_REST_API_KEY_NOT_CONFIGURED',
    });
  });

  it('카카오 키워드 검색 응답을 표준 장소 검색 결과(구·지하철역·좌표)로 변환한다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meta: {
            total_count: 25,
            pageable_count: 25,
            is_end: false,
          },
          documents: [
            {
              id: '26808998',
              place_name: '서울숲',
              category_name: '여행 > 공원 > 도시근린공원',
              category_group_code: 'AT4',
              category_group_name: '관광명소',
              address_name: '서울 성동구 성수동1가 685-20',
              road_address_name: '서울 성동구 뚝섬로 273',
              x: '127.0374',
              y: '37.5444',
            },
            {
              id: '21160803',
              place_name: '서울숲역 수인분당선',
              category_name: '교통,수송 > 지하철,전철 > 수도권수인분당선',
              category_group_code: 'SW8',
              category_group_name: '지하철역',
              address_name: '서울 성동구 성수동1가 656-470',
              road_address_name: '서울 성동구 왕십리로 77',
              x: '127.0448',
              y: '37.5436',
            },
            {
              id: 'invalid-coords',
              place_name: '좌표누락장소',
              category_name: '기타',
              category_group_code: '',
              category_group_name: '',
              address_name: '서울 강남구',
              road_address_name: '',
              x: 'not-a-number',
              y: '37.5',
            },
            {
              id: 'empty-coords',
              place_name: '빈좌표장소',
              category_name: '기타',
              category_group_code: '',
              category_group_name: '',
              address_name: '서울 강남구',
              road_address_name: '',
              x: '   ',
              y: '',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = new KakaoLocalClient();
    const result = await client.searchByKeyword(
      { q: '서울숲', page: 1, size: 15 },
      {
        apiKey: 'test-rest-key',
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toContain(
      'https://dapi.kakao.com/v2/local/search/keyword.json',
    );
    expect(calledUrl).toContain('query=%EC%84%9C%EC%9A%B8%EC%88%B2');
    expect(calledUrl).toContain('page=1');
    expect(calledUrl).toContain('size=15');
    expect(init.headers).toMatchObject({
      Authorization: 'KakaoAK test-rest-key',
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
        {
          externalPlaceId: '21160803',
          name: '서울숲역 수인분당선',
          address: '서울 성동구 왕십리로 77',
          district: '성동구',
          category: '지하철역',
          subwayLine: '서울숲역',
          latitude: 37.5436,
          longitude: 127.0448,
        },
      ],
      meta: {
        page: 1,
        size: 15,
        totalCount: 25,
        isEnd: false,
      },
    });
  });

  it('카카오 API가 오류나 네트워크 예외를 반환하면 502 EXTERNAL_API_UNAVAILABLE을 던진다', async () => {
    const client = new KakaoLocalClient();

    const httpError = await client
      .searchByKeyword(
        { q: '서울숲', page: 1, size: 15 },
        {
          apiKey: 'test-rest-key',
          fetchFn: vi
            .fn()
            .mockResolvedValue(
              new Response('unauthorized', { status: 401 }),
            ) as unknown as typeof fetch,
        },
      )
      .catch((error: unknown) => error);

    expect(httpError).toBeInstanceOf(AppException);
    expect((httpError as AppException).getStatus()).toBe(
      HttpStatus.BAD_GATEWAY,
    );
    expect((httpError as AppException).getResponse()).toMatchObject({
      code: 'EXTERNAL_API_UNAVAILABLE',
    });

    const netError = await client
      .searchByKeyword(
        { q: '서울숲', page: 1, size: 15 },
        {
          apiKey: 'test-rest-key',
          fetchFn: vi
            .fn()
            .mockRejectedValue(
              new Error('network timeout'),
            ) as unknown as typeof fetch,
        },
      )
      .catch((error: unknown) => error);

    expect(netError).toBeInstanceOf(AppException);
    expect((netError as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect((netError as AppException).getResponse()).toMatchObject({
      code: 'EXTERNAL_API_UNAVAILABLE',
    });
  });
});

describe('좌표 기반 법정동 조회', () => {
  const client = new KakaoLocalClient();

  it('경도와 위도를 전송하고 행정동 다음에 있는 법정동을 사용한다', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        documents: [
          {
            region_type: 'H',
            region_2depth_name: '마포구',
            region_3depth_name: '서강동',
          },
          {
            region_type: 'B',
            region_2depth_name: '마포구',
            region_3depth_name: '상수동',
          },
        ],
      }),
    );
    await expect(
      client.findLegalDong(37.5477, 126.9228, { apiKey: 'test', fetchFn }),
    ).resolves.toBe('마포구 상수동');
    expect(fetchFn).toHaveBeenCalledWith(
      'https://dapi.kakao.com/v2/local/geo/coord2regioncode.json?x=126.9228&y=37.5477',
      expect.objectContaining({
        headers: { Authorization: 'KakaoAK test' },
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it.each([
    Response.json({
      documents: [
        {
          region_type: 'H',
          region_2depth_name: '마포구',
          region_3depth_name: '서강동',
        },
      ],
    }),
    Response.json({ documents: [] }),
    new Response(null, { status: 429 }),
  ])('법정동이 없거나 조회가 거부되면 null을 반환한다', async (response) => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(
      client.findLegalDong(37.54, 126.92, { apiKey: 'test', fetchFn }),
    ).resolves.toBeNull();
  });

  it('네트워크 오류 시 null을 반환한다', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network'));
    await expect(
      client.findLegalDong(37.54, 126.92, { apiKey: 'test', fetchFn }),
    ).resolves.toBeNull();
  });
});
