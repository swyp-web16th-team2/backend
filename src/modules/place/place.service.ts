import { Injectable } from '@nestjs/common';
import { KakaoLocalClient } from './kakao-local.client.js';
import type { PlaceSearchCommand, PlaceSearchResult } from './place.entity.js';

@Injectable()
export class PlaceService {
  constructor(private readonly kakaoLocalClient: KakaoLocalClient) {}

  async searchPlaces(command: PlaceSearchCommand): Promise<PlaceSearchResult> {
    return this.kakaoLocalClient.searchByKeyword(command);
  }
}
