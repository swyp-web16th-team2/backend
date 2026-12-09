import { Injectable } from '@nestjs/common';
import { TopisApiError } from './acc-info.parser.js';

// 서울 열린데이터광장 실시간 돌발 정보(AccInfo). JSON을 지원하지 않아서 xml로 받는다.
// 이 API는 https가 아니라 http + 8088 포트만 연다.
const BASE_URL = 'http://openapi.seoul.go.kr:8088';
// 한 번에 최대 1,000건까지 받을 수 있다. 서울 전체가 보통 수십 건이라 한 번이면 된다.
const PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 10_000;

export interface TopisAccInfoClientOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

@Injectable()
export class TopisAccInfoClient {
  /** AccInfo XML 원문을 받아 온다. 인증키는 URL 경로에 들어가므로 에러 메시지에 URL을 남기지 않는다. */
  async fetchAccInfoXml(options?: TopisAccInfoClientOptions): Promise<string> {
    const apiKey = (
      options && 'apiKey' in options
        ? options.apiKey
        : process.env.SEOUL_OPENAPI_KEY
    )?.trim();

    if (!apiKey) {
      throw new TopisApiError(
        'NOT_CONFIGURED',
        'SEOUL_OPENAPI_KEY가 설정되지 않았습니다.',
      );
    }

    const url = `${BASE_URL}/${encodeURIComponent(apiKey)}/xml/AccInfo/1/${PAGE_SIZE}/`;
    const fetchFn = options?.fetchFn ?? globalThis.fetch;

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new TopisApiError(
        'NETWORK_ERROR',
        `AccInfo 요청에 실패했습니다: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }

    if (!response.ok) {
      throw new TopisApiError(
        `HTTP_${response.status}`,
        `AccInfo가 HTTP ${response.status}을 반환했습니다.`,
      );
    }

    return response.text();
  }
}
