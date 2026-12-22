import { Injectable } from '@nestjs/common';
import type { LatLngBox } from '../common/geo.js';
import { ItsApiError, parseItsEventResponse } from './its-event.parser.js';
import type { ItsEventItem } from './its-event.parser.js';

// ITS 국가교통정보센터 돌발상황정보. 서울시 TOPIS가 장애일 때만 쓰는 예비 출처다.
// 2026-12-22 실측: https://openapi.its.go.kr:9443/eventInfo (www.its.go.kr:9443은 404)
// 키는 월 1,000건 한도로 발급받았다. 호출 빈도는 RoadIncidentSyncService에서 30분에 한 번으로 제한한다.
const BASE_URL = 'https://openapi.its.go.kr:9443/eventInfo';
const REQUEST_TIMEOUT_MS = 10_000;

/** 서울 전체를 덮는 범위. 경기도 가장자리 고속도로도 조금 들어오지만 지도는 확정 장소 반경 1km만 보여준다. */
export const SEOUL_EVENT_BOX: LatLngBox = {
  minLatitude: 37.41,
  maxLatitude: 37.72,
  minLongitude: 126.76,
  maxLongitude: 127.18,
};

export interface ItsEventClientOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

/** ITS_API_KEY가 설정돼 있는지. 없으면 예비 수집을 하지 않는다. */
export function hasItsApiKey(): boolean {
  return !!process.env.ITS_API_KEY?.trim();
}

@Injectable()
export class ItsEventClient {
  /** 범위 안의 돌발상황 목록. 인증키가 URL에 들어가므로 에러 메시지에 URL을 남기지 않는다. */
  async fetchEvents(
    box: LatLngBox = SEOUL_EVENT_BOX,
    options?: ItsEventClientOptions,
  ): Promise<ItsEventItem[]> {
    const apiKey = (
      options && 'apiKey' in options ? options.apiKey : process.env.ITS_API_KEY
    )?.trim();
    if (!apiKey) {
      throw new ItsApiError(
        'NOT_CONFIGURED',
        'ITS_API_KEY가 설정되지 않았습니다.',
      );
    }

    const params = new URLSearchParams({
      apiKey,
      type: 'all',
      eventType: 'all',
      minX: String(box.minLongitude),
      maxX: String(box.maxLongitude),
      minY: String(box.minLatitude),
      maxY: String(box.maxLatitude),
      getType: 'json',
    });
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    let response: Response;
    try {
      response = await fetchFn(`${BASE_URL}?${params.toString()}`, {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ItsApiError(
        'NETWORK_ERROR',
        `ITS eventInfo 요청에 실패했습니다: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }

    if (!response.ok) {
      throw new ItsApiError(
        `HTTP_${response.status}`,
        `ITS eventInfo가 HTTP ${response.status}을 반환했습니다.`,
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ItsApiError(
        'INVALID_JSON',
        'ITS eventInfo 응답 JSON을 읽지 못했습니다.',
      );
    }
    return parseItsEventResponse(body);
  }
}
