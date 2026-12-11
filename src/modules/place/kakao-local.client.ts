import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  KakaoCategoryGroupCode,
  KakaoCategoryPlace,
  KakaoCategorySearchCommand,
  KakaoCategorySearchResult,
  PlaceSearchCommand,
  PlaceSearchItem,
  PlaceSearchResult,
} from './place.entity.js';

const KAKAO_KEYWORD_SEARCH_URL =
  'https://dapi.kakao.com/v2/local/search/keyword.json';
const KAKAO_CATEGORY_SEARCH_URL =
  'https://dapi.kakao.com/v2/local/search/category.json';
const KAKAO_REGION_CODE_URL =
  'https://dapi.kakao.com/v2/local/geo/coord2regioncode.json';
const REGION_LOOKUP_TIMEOUT_MS = 1_000;
const SEARCH_TIMEOUT_MS = 5_000;
// 카카오 카테고리 검색은 한 페이지 최대 15건이다. 주변 추천은 카테고리별 가까운 15곳만 쓴다.
const CATEGORY_PAGE_SIZE = 15;

export interface KakaoLocalClientOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

interface KakaoKeywordDocument {
  id?: unknown;
  place_name?: unknown;
  category_name?: unknown;
  category_group_code?: unknown;
  category_group_name?: unknown;
  address_name?: unknown;
  road_address_name?: unknown;
  x?: unknown;
  y?: unknown;
}

interface KakaoKeywordResponse {
  meta?: {
    total_count?: unknown;
    is_end?: unknown;
  };
  documents?: KakaoKeywordDocument[];
}

function resolveKakaoRestApiKey(options?: KakaoLocalClientOptions): string {
  const apiKey = (
    options && 'apiKey' in options
      ? options.apiKey
      : process.env.KAKAO_REST_API_KEY
  )?.trim();

  if (!apiKey) {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'KAKAO_REST_API_KEY_NOT_CONFIGURED',
      '장소 검색 API 키가 설정되지 않았습니다.',
    );
  }

  return apiKey;
}

function trimToMax(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, maxLength);
}

function extractDistrictLabel(address: string): string | null {
  if (!address) {
    return null;
  }
  const tokens = address.trim().split(/\s+/);
  // 예: "서울 성동구 ..." -> "성동구", "경기 성남시 분당구 ..." -> "성남시 분당구"
  if (
    tokens.length >= 3 &&
    tokens[1].endsWith('시') &&
    tokens[2].endsWith('구')
  ) {
    return `${tokens[1]} ${tokens[2]}`.slice(0, 50);
  }
  if (tokens.length >= 2 && /[구시군]$/.test(tokens[1])) {
    return tokens[1].slice(0, 50);
  }
  const guOrGun = tokens.find((token) => /[구군]$/.test(token));
  return guOrGun ? guOrGun.slice(0, 50) : null;
}

function extractCategory(doc: KakaoKeywordDocument): string | null {
  const groupName = trimToMax(doc.category_group_name, 50);
  if (groupName) {
    return groupName;
  }
  if (typeof doc.category_name === 'string') {
    const parts = doc.category_name
      .split('>')
      .map((part) => part.trim())
      .filter(Boolean);
    const leaf = parts.at(-1);
    if (leaf) {
      return leaf.slice(0, 50);
    }
  }
  return null;
}

function extractSubwayLine(
  doc: KakaoKeywordDocument,
  placeName: string,
): string | null {
  const isSubwayStation =
    doc.category_group_code === 'SW8' ||
    (typeof doc.category_name === 'string' &&
      doc.category_name.includes('지하철,전철'));
  if (!isSubwayStation) {
    return null;
  }

  const firstToken = placeName.split(/\s+/)[0]?.trim();
  if (!firstToken) {
    return null;
  }
  return firstToken.slice(0, 50);
}

function parseCoordinate(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Number.NaN;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? Number(trimmed) : Number.NaN;
  }
  return Number.NaN;
}

function mapDocument(doc: KakaoKeywordDocument): PlaceSearchItem | null {
  const externalPlaceId = trimToMax(doc.id, 100);
  const name = trimToMax(doc.place_name, 100);
  const jibunAddress = trimToMax(doc.address_name, 255);
  const roadAddress = trimToMax(doc.road_address_name, 255);
  const address = roadAddress || jibunAddress;

  const latitude = parseCoordinate(doc.y);
  const longitude = parseCoordinate(doc.x);

  if (
    !externalPlaceId ||
    !name ||
    !address ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return {
    externalPlaceId,
    name,
    address,
    district: extractDistrictLabel(jibunAddress || roadAddress),
    category: extractCategory(doc),
    subwayLine: extractSubwayLine(doc, name),
    latitude,
    longitude,
  };
}

interface KakaoCategoryDocument extends KakaoKeywordDocument {
  phone?: unknown;
  place_url?: unknown;
  distance?: unknown;
}

function extractCategoryDetail(categoryName: unknown): string | null {
  if (typeof categoryName !== 'string') {
    return null;
  }
  // 두 번째 단계를 쓴다. 피그마 카드의 "카페", "공원", "일식" 수준과 맞고,
  // 마지막 단계는 "스타벅스"처럼 브랜드명이 들어올 수 있어서 쓰지 않는다.
  // 예: "음식점 > 일식 > 초밥,롤" -> "일식", "여행 > 공원 > 도시근린공원" -> "공원"
  const parts = categoryName
    .split('>')
    .map((part) => part.trim())
    .filter(Boolean);
  const detail = parts[1] ?? parts[0];
  return detail ? detail.slice(0, 50) : null;
}

function mapCategoryDocument(
  doc: KakaoCategoryDocument,
  categoryGroupCode: KakaoCategoryGroupCode,
): KakaoCategoryPlace | null {
  const externalPlaceId = trimToMax(doc.id, 100);
  const name = trimToMax(doc.place_name, 100);
  const address =
    trimToMax(doc.road_address_name, 255) || trimToMax(doc.address_name, 255);
  const latitude = parseCoordinate(doc.y);
  const longitude = parseCoordinate(doc.x);
  const distanceM = parseCoordinate(doc.distance);

  if (
    !externalPlaceId ||
    !name ||
    !address ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(distanceM) ||
    distanceM < 0
  ) {
    return null;
  }

  const placeUrl = trimToMax(doc.place_url, 255);
  return {
    externalPlaceId,
    name,
    categoryGroupCode,
    categoryDetail: extractCategoryDetail(doc.category_name),
    address,
    phone: trimToMax(doc.phone, 30) || null,
    latitude,
    longitude,
    distanceM: Math.round(distanceM),
    kakaoPlaceUrl: placeUrl.startsWith('http') ? placeUrl : null,
  };
}

@Injectable()
export class KakaoLocalClient {
  private readonly logger = new Logger(KakaoLocalClient.name);

  async findLegalDong(
    latitude: number,
    longitude: number,
    options?: KakaoLocalClientOptions,
  ): Promise<string | null> {
    try {
      const apiKey = resolveKakaoRestApiKey(options);
      const url = new URL(KAKAO_REGION_CODE_URL);
      url.searchParams.set('x', String(longitude));
      url.searchParams.set('y', String(latitude));
      const fetchFn = options?.fetchFn ?? globalThis.fetch;
      const response = await fetchFn(url.toString(), {
        headers: { Authorization: `KakaoAK ${apiKey}` },
        signal: AbortSignal.timeout(REGION_LOOKUP_TIMEOUT_MS),
      });
      if (!response.ok) return null;

      const payload = (await response.json()) as {
        documents?: {
          region_type?: string;
          region_2depth_name?: string;
          region_3depth_name?: string;
        }[];
      };
      const legalRegion = payload.documents?.find(
        (doc) => doc.region_type === 'B',
      );
      const district = legalRegion?.region_2depth_name
        ?.trim()
        .split(/\s+/)
        .at(-1);
      const dong = legalRegion?.region_3depth_name?.trim();
      return district?.endsWith('구') && dong && /(?:동|[0-9]+가)$/.test(dong)
        ? `${district} ${dong}`
        : null;
    } catch {
      return null;
    }
  }

  async searchByKeyword(
    command: PlaceSearchCommand,
    options?: KakaoLocalClientOptions,
  ): Promise<PlaceSearchResult> {
    const apiKey = resolveKakaoRestApiKey(options);
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    const url = new URL(KAKAO_KEYWORD_SEARCH_URL);
    url.searchParams.set('query', command.q);
    url.searchParams.set('page', String(command.page));
    url.searchParams.set('size', String(command.size));

    let response: Response;
    try {
      response = await fetchFn(url.toString(), {
        method: 'GET',
        headers: {
          Authorization: `KakaoAK ${apiKey}`,
        },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        `Kakao Local keyword search network error: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    if (!response.ok) {
      this.logger.error(
        `Kakao Local keyword search failed with HTTP ${response.status}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 서비스 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    let payload: KakaoKeywordResponse;
    try {
      payload = (await response.json()) as KakaoKeywordResponse;
    } catch (error) {
      this.logger.error(
        `Kakao Local keyword search invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 응답을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    const documents = Array.isArray(payload.documents) ? payload.documents : [];
    const items = documents
      .map(mapDocument)
      .filter((item): item is PlaceSearchItem => item !== null);

    const rawTotal = payload.meta?.total_count;
    const totalCount =
      typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : 0;
    const isEnd =
      typeof payload.meta?.is_end === 'boolean' ? payload.meta.is_end : true;

    return {
      items,
      meta: {
        page: command.page,
        size: command.size,
        totalCount,
        isEnd,
      },
    };
  }

  /**
   * 기준 좌표 반경 안의 카테고리 장소를 가까운 순으로 한 페이지(최대 15건) 가져온다.
   * 카카오 운영정책상 결과를 저장·캐싱하지 않고 매번 실시간으로 호출한다.
   */
  async searchByCategory(
    command: KakaoCategorySearchCommand,
    options?: KakaoLocalClientOptions,
  ): Promise<KakaoCategorySearchResult> {
    const apiKey = resolveKakaoRestApiKey(options);
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    const url = new URL(KAKAO_CATEGORY_SEARCH_URL);
    url.searchParams.set('category_group_code', command.categoryGroupCode);
    url.searchParams.set('x', String(command.longitude));
    url.searchParams.set('y', String(command.latitude));
    url.searchParams.set('radius', String(command.radiusM));
    url.searchParams.set('sort', 'distance');
    url.searchParams.set('page', '1');
    url.searchParams.set('size', String(CATEGORY_PAGE_SIZE));

    let response: Response;
    try {
      response = await fetchFn(url.toString(), {
        method: 'GET',
        headers: { Authorization: `KakaoAK ${apiKey}` },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        `Kakao Local category search network error: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    if (!response.ok) {
      this.logger.error(
        `Kakao Local category search failed with HTTP ${response.status}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 서비스 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    let payload: KakaoKeywordResponse & { documents?: KakaoCategoryDocument[] };
    try {
      payload = (await response.json()) as typeof payload;
    } catch (error) {
      this.logger.error(
        `Kakao Local category search invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'EXTERNAL_API_UNAVAILABLE',
        '외부 지도 검색 응답을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    const documents = Array.isArray(payload.documents) ? payload.documents : [];
    const places = documents
      .map((doc) => mapCategoryDocument(doc, command.categoryGroupCode))
      .filter((place): place is KakaoCategoryPlace => place !== null);

    const rawTotal = payload.meta?.total_count;
    const totalCount =
      typeof rawTotal === 'number' && Number.isFinite(rawTotal)
        ? rawTotal
        : places.length;

    return { places, totalCount };
  }
}
