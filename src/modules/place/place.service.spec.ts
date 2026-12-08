import { describe, expect, it, vi } from 'vitest';
import type { KakaoLocalClient } from './kakao-local.client.js';
import type {
  KakaoCategoryGroupCode,
  KakaoCategorySearchCommand,
} from './place.entity.js';
import { PlaceService } from './place.service.js';

function fakeClient() {
  const searchByCategory = vi.fn(
    async (command: KakaoCategorySearchCommand) => {
      const distances: Record<KakaoCategoryGroupCode, number> = {
        FD6: 300,
        CE7: 50,
        AT4: 120,
        CT1: 700,
      };
      return {
        totalCount: 10,
        places: [
          {
            externalPlaceId: command.categoryGroupCode,
            name: command.categoryGroupCode,
            categoryGroupCode: command.categoryGroupCode,
            categoryDetail: null,
            address: '서울 성동구',
            phone: null,
            latitude: 37.5,
            longitude: 127.0,
            distanceM: distances[command.categoryGroupCode],
            kakaoPlaceUrl: null,
          },
        ],
      };
    },
  );
  return {
    client: { searchByCategory } as unknown as KakaoLocalClient,
    searchByCategory,
  };
}

describe('PlaceService.searchNearby', () => {
  it('ALL이면 4개 카테고리를 반경 800m로 조회해 거리순으로 합치고 전체 건수를 더한다', async () => {
    const { client, searchByCategory } = fakeClient();
    const service = new PlaceService(client);

    const result = await service.searchNearby({
      latitude: 37.5444,
      longitude: 127.0374,
      category: 'ALL',
    });

    expect(
      searchByCategory.mock.calls.map(([command]) => command.categoryGroupCode),
    ).toEqual(['FD6', 'CE7', 'AT4', 'CT1']);
    expect(searchByCategory).toHaveBeenCalledWith({
      categoryGroupCode: 'FD6',
      latitude: 37.5444,
      longitude: 127.0374,
      radiusM: 800,
    });
    expect(result.radiusM).toBe(800);
    expect(result.totalCount).toBe(40);
    expect(result.items.map((item) => item.externalPlaceId)).toEqual([
      'CE7',
      'AT4',
      'FD6',
      'CT1',
    ]);
  });

  it('PLAY면 관광명소와 문화시설 두 카테고리만 조회한다', async () => {
    const { client, searchByCategory } = fakeClient();

    const result = await new PlaceService(client).searchNearby({
      latitude: 37.5444,
      longitude: 127.0374,
      category: 'PLAY',
    });

    expect(searchByCategory).toHaveBeenCalledTimes(2);
    expect(result.items.every((item) => item.category === 'PLAY')).toBe(true);
  });

  it('카테고리 하나라도 실패하면 에러를 그대로 올린다', async () => {
    const searchByCategory = vi
      .fn()
      .mockResolvedValueOnce({ totalCount: 0, places: [] })
      .mockRejectedValueOnce(new Error('kakao down'));
    const service = new PlaceService({
      searchByCategory,
    } as unknown as KakaoLocalClient);

    await expect(
      service.searchNearby({
        latitude: 37.5444,
        longitude: 127.0374,
        category: 'ALL',
      }),
    ).rejects.toThrow('kakao down');
  });
});
