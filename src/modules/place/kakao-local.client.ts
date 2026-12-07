import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  PlaceSearchCommand,
  PlaceSearchItem,
  PlaceSearchResult,
} from './place.entity.js';

const KAKAO_KEYWORD_SEARCH_URL =
  'https://dapi.kakao.com/v2/local/search/keyword.json';
const SEARCH_TIMEOUT_MS = 5_000;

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

@Injectable()
export class KakaoLocalClient {
  private readonly logger = new Logger(KakaoLocalClient.name);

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
}
