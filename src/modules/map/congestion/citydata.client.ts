import { Injectable } from '@nestjs/common';
import { CitydataApiError } from './citydata.parser.js';

// 서울시 실시간 도시데이터(인구). 도로통제(AccInfo)와 같은 서울 열린데이터광장 인증키를 쓴다.
// http + 8088 포트만 열려 있다.
const BASE_URL = 'http://openapi.seoul.go.kr:8088';
// 지도 API 요청 중에 부르기 때문에 오래 기다리지 않는다.
const REQUEST_TIMEOUT_MS = 3_000;

export interface CitydataClientOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

@Injectable()
export class CitydataClient {
  /** 장소 코드(예: POI009) 하나의 실시간 인구 데이터를 JSON으로 받아 온다. */
  async fetchArea(
    areaCode: string,
    options?: CitydataClientOptions,
  ): Promise<unknown> {
    const apiKey = (
      options && 'apiKey' in options
        ? options.apiKey
        : process.env.SEOUL_OPENAPI_KEY
    )?.trim();
    if (!apiKey) {
      throw new CitydataApiError(
        'NOT_CONFIGURED',
        'SEOUL_OPENAPI_KEY가 설정되지 않았습니다.',
      );
    }

    // 인증키가 경로에 들어가므로 에러 메시지에 URL을 남기지 않는다.
    const url = `${BASE_URL}/${encodeURIComponent(apiKey)}/json/citydata_ppltn/1/5/${encodeURIComponent(areaCode)}`;
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new CitydataApiError(
        'NETWORK_ERROR',
        `도시데이터 요청에 실패했습니다: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }

    if (!response.ok) {
      throw new CitydataApiError(
        `HTTP_${response.status}`,
        `도시데이터가 HTTP ${response.status}을 반환했습니다.`,
      );
    }

    try {
      return (await response.json()) as unknown;
    } catch {
      throw new CitydataApiError(
        'INVALID_JSON',
        '도시데이터 응답 JSON을 읽지 못했습니다.',
      );
    }
  }
}
