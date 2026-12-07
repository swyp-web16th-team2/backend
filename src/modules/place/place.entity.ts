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
