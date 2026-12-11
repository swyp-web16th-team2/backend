import { Injectable } from '@nestjs/common';
import { KakaoLocalClient } from './kakao-local.client.js';
import {
  kakaoCodesFor,
  mergeNearbyPlaces,
  NEARBY_RADIUS_M,
} from './place-nearby.js';
import type {
  NearbyPlaceCommand,
  NearbyPlaceResult,
  PlaceSearchCommand,
  PlaceSearchResult,
} from './place.entity.js';

@Injectable()
export class PlaceService {
  constructor(private readonly kakaoLocalClient: KakaoLocalClient) {}

  async searchPlaces(command: PlaceSearchCommand): Promise<PlaceSearchResult> {
    const result = await this.kakaoLocalClient.searchByKeyword(command);
    const keyword = command.q.normalize().toLowerCase();
    const matchesName = (name: string) =>
      name.normalize().toLowerCase().includes(keyword);

    return {
      ...result,
      items: result.items.toSorted(
        (a, b) => Number(matchesName(b.name)) - Number(matchesName(a.name)),
      ),
    };
  }

  /**
   * 기준 좌표 반경 800m 안의 주변 장소를 가까운 순으로 돌려준다.
   * ALL·PLAY는 카카오 카테고리 여러 개를 동시에 불러 합친다. 하나라도 실패하면 전체를 실패로 본다.
   */
  async searchNearby(command: NearbyPlaceCommand): Promise<NearbyPlaceResult> {
    const results = await Promise.all(
      kakaoCodesFor(command.category).map((categoryGroupCode) =>
        this.kakaoLocalClient.searchByCategory({
          categoryGroupCode,
          latitude: command.latitude,
          longitude: command.longitude,
          radiusM: NEARBY_RADIUS_M,
        }),
      ),
    );

    return {
      radiusM: NEARBY_RADIUS_M,
      totalCount: results.reduce((sum, result) => sum + result.totalCount, 0),
      items: mergeNearbyPlaces(results.flatMap((result) => result.places)),
    };
  }
}
