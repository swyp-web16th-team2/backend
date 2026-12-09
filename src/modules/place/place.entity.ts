export interface PlaceSearchCommand {
  q: string;
  page: number;
  size: number;
}

export interface PlaceSearchItem {
  externalPlaceId: string;
  name: string;
  address: string;
  district: string | null;
  category: string | null;
  subwayLine: string | null;
  latitude: number;
  longitude: number;
}

export interface PlaceSearchMeta {
  page: number;
  size: number;
  totalCount: number;
  isEnd: boolean;
}

export interface PlaceSearchResult {
  items: PlaceSearchItem[];
  meta: PlaceSearchMeta;
}

/** 주변 추천 카테고리. PLAY는 카카오 관광명소(AT4) + 문화시설(CT1)을 합친 것이다. */
export const NEARBY_CATEGORY_VALUES = ['ALL', 'FOOD', 'CAFE', 'PLAY'] as const;
export type NearbyCategory = (typeof NEARBY_CATEGORY_VALUES)[number];
export type NearbyItemCategory = Exclude<NearbyCategory, 'ALL'>;

/** 카카오 카테고리 그룹 코드 (음식점 FD6, 카페 CE7, 관광명소 AT4, 문화시설 CT1). */
export type KakaoCategoryGroupCode = 'FD6' | 'CE7' | 'AT4' | 'CT1';

export interface KakaoCategorySearchCommand {
  categoryGroupCode: KakaoCategoryGroupCode;
  latitude: number;
  longitude: number;
  radiusM: number;
}

/** 카카오 카테고리 검색 결과 한 건 (우리 카테고리로 묶기 전). */
export interface KakaoCategoryPlace {
  externalPlaceId: string;
  name: string;
  categoryGroupCode: KakaoCategoryGroupCode;
  categoryDetail: string | null;
  address: string;
  phone: string | null;
  latitude: number;
  longitude: number;
  distanceM: number;
  kakaoPlaceUrl: string | null;
}

export interface KakaoCategorySearchResult {
  places: KakaoCategoryPlace[];
  totalCount: number;
}

export interface NearbyPlaceCommand {
  latitude: number;
  longitude: number;
  category: NearbyCategory;
}

export interface NearbyPlaceItem {
  externalPlaceId: string;
  name: string;
  category: NearbyItemCategory;
  categoryDetail: string | null;
  address: string;
  phone: string | null;
  latitude: number;
  longitude: number;
  distanceM: number;
  walkMinutes: number;
  kakaoPlaceUrl: string | null;
}

export interface NearbyPlaceResult {
  radiusM: number;
  totalCount: number;
  items: NearbyPlaceItem[];
}
