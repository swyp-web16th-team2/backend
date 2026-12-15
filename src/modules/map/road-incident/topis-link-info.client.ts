import { Injectable } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';
import { TopisApiError } from './acc-info.parser.js';
import type { RoadLinkInfo } from './road-incident.entity.js';

// 서울 열린데이터광장 링크 정보(LinkInfo). TOPIS 돌발 정보의 link_id로 도로명과 구간 시작·끝 지점을 찾는다.
// 2026-12-15 실측: /xml/LinkInfo/1/5/1230029600 → road_name 탄천동로, st_node_nm 종합운동장삼거리, ed_node_nm 청담IC
// AccInfo와 같은 인증키, 같은 http + 8088 포트를 쓴다.
const BASE_URL = 'http://openapi.seoul.go.kr:8088';
const REQUEST_TIMEOUT_MS = 3_000;

const RESULT_OK = 'INFO-000';
const RESULT_NO_DATA = 'INFO-200';

const xmlParser = new XMLParser({
  // link_id 같은 숫자 문자열이 숫자로 바뀌지 않게 문자열로 받는다.
  parseTagValue: false,
  isArray: (tagName) => tagName === 'row',
});

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function nullable(value: string): string | null {
  return value ? value : null;
}

/** LinkInfo XML을 읽는다. 데이터가 없으면 null, 결과 코드가 이상하면 TopisApiError. */
export function parseLinkInfoXml(xml: string): RoadLinkInfo | null {
  let doc: Record<string, any>;
  try {
    doc = xmlParser.parse(xml) as Record<string, any>;
  } catch {
    throw new TopisApiError(
      'INVALID_XML',
      'LinkInfo 응답 XML을 읽지 못했습니다.',
    );
  }

  const root = doc?.LinkInfo as Record<string, any> | undefined;
  const result = (root?.RESULT ?? doc?.RESULT) as
    Record<string, unknown> | undefined;
  const code = text(result?.CODE);

  if (code === RESULT_NO_DATA) return null;
  if (code !== RESULT_OK || !root) {
    throw new TopisApiError(
      code || 'UNKNOWN',
      text(result?.MESSAGE) || 'LinkInfo 응답 결과 코드가 올바르지 않습니다.',
    );
  }

  const row = Array.isArray(root.row)
    ? (root.row[0] as Record<string, unknown> | undefined)
    : undefined;
  if (!row) return null;

  const info: RoadLinkInfo = {
    roadName: nullable(text(row.road_name)),
    startNodeName: nullable(text(row.st_node_nm)),
    endNodeName: nullable(text(row.ed_node_nm)),
  };
  if (!info.roadName && !info.startNodeName && !info.endNodeName) return null;
  return info;
}

export interface TopisLinkInfoClientOptions {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

@Injectable()
export class TopisLinkInfoClient {
  /** link_id 하나의 도로명·구간을 받아 온다. 인증키가 URL에 들어가므로 에러 메시지에 URL을 남기지 않는다. */
  async fetchLinkInfo(
    linkId: string,
    options?: TopisLinkInfoClientOptions,
  ): Promise<RoadLinkInfo | null> {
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

    const url = `${BASE_URL}/${encodeURIComponent(apiKey)}/xml/LinkInfo/1/1/${encodeURIComponent(linkId)}`;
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
        `LinkInfo 요청에 실패했습니다: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }

    if (!response.ok) {
      throw new TopisApiError(
        `HTTP_${response.status}`,
        `LinkInfo가 HTTP ${response.status}을 반환했습니다.`,
      );
    }

    return parseLinkInfoXml(await response.text());
  }
}
