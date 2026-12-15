import { XMLParser } from 'fast-xml-parser';
import type { RoadIncident, RoadIncidentType } from './road-incident.entity.js';
import { normalizeIncidentText } from './road-incident-text.js';
import { tmToWgs84 } from './tm-coordinate.js';

// TOPIS 실시간 돌발 정보(AccInfo) XML 응답을 읽고 RoadIncident로 바꾸는 순수 함수 모음.
// 외부 호출이 없어서 단위 테스트로 대부분을 검증한다.

/** XML의 row 하나를 필드 이름만 camelCase로 옮긴 값. 모두 문자열 그대로 둔다. */
export interface AccInfoRow {
  accId: string;
  occrDate: string;
  occrTime: string;
  expClrDate: string;
  expClrTime: string;
  accType: string;
  accDtype: string;
  linkId: string;
  grs80tmX: string;
  grs80tmY: string;
  accInfo: string;
  accRoadCode: string;
}

export interface AccInfoParseResult {
  totalCount: number;
  rows: AccInfoRow[];
}

/** 서울 열린데이터광장이 정상 외 결과 코드를 돌려줬을 때 던진다. */
export class TopisApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TopisApiError';
  }
}

// 서울 열린데이터광장 결과 코드: INFO-000 정상, INFO-200 데이터 없음.
const RESULT_OK = 'INFO-000';
const RESULT_NO_DATA = 'INFO-200';

const xmlParser = new XMLParser({
  // "0930" 같은 시간이 930 숫자로 바뀌지 않게 모든 값을 문자열로 받는다.
  parseTagValue: false,
  // row가 1건이면 객체, 여러 건이면 배열로 오기 때문에 항상 배열로 맞춘다.
  isArray: (tagName) => tagName === 'row',
});

function text(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  return '';
}

/** AccInfo XML 문자열을 row 목록으로 바꾼다. 결과 코드가 정상이 아니면 TopisApiError. */
export function parseAccInfoXml(xml: string): AccInfoParseResult {
  let doc: Record<string, any>;
  try {
    doc = xmlParser.parse(xml) as Record<string, any>;
  } catch {
    throw new TopisApiError(
      'INVALID_XML',
      'AccInfo 응답 XML을 읽지 못했습니다.',
    );
  }

  // 정상 응답은 <AccInfo> 안에 RESULT가 있고, 오류 응답은 최상위가 <RESULT>다.
  const root = doc?.AccInfo as Record<string, any> | undefined;
  const result = (root?.RESULT ?? doc?.RESULT) as
    Record<string, unknown> | undefined;
  const code = text(result?.CODE);
  const message = text(result?.MESSAGE);

  if (code === RESULT_NO_DATA) {
    return { totalCount: 0, rows: [] };
  }
  if (code !== RESULT_OK || !root) {
    throw new TopisApiError(
      code || 'UNKNOWN',
      message || 'AccInfo 응답 결과 코드가 올바르지 않습니다.',
    );
  }

  const rawRows = Array.isArray(root.row) ? root.row : [];
  const rows: AccInfoRow[] = rawRows.map((row: Record<string, unknown>) => ({
    accId: text(row.acc_id),
    occrDate: text(row.occr_date),
    occrTime: text(row.occr_time),
    expClrDate: text(row.exp_clr_date),
    expClrTime: text(row.exp_clr_time),
    accType: text(row.acc_type),
    accDtype: text(row.acc_dtype),
    linkId: text(row.link_id),
    grs80tmX: text(row.grs80tm_x),
    grs80tmY: text(row.grs80tm_y),
    accInfo: text(row.acc_info),
    accRoadCode: text(row.acc_road_code),
  }));

  const totalCount = Number.parseInt(text(root.list_total_count), 10);

  return {
    totalCount: Number.isNaN(totalCount) ? rows.length : totalCount,
    rows,
  };
}

/**
 * TOPIS 날짜(YYYYMMDD)와 시간(HHMM 또는 HHMMSS, KST)을 Date로 바꾼다.
 * 실측 데이터에 HHMM과 HHMMSS가 섞여 있어서 둘 다 받는다. 시간이 비어 있으면 00:00:00.
 * 형식이 틀리거나 없는 날짜(예: 2월 30일)면 null.
 */
export function parseKstDateTime(date: string, time: string): Date | null {
  const dateDigits = date.trim();
  if (!/^\d{8}$/.test(dateDigits)) return null;

  let timeDigits = time.trim();
  if (!/^\d*$/.test(timeDigits)) return null;
  if (timeDigits.length <= 4) {
    timeDigits = timeDigits.padStart(4, '0') + '00';
  }
  if (timeDigits.length !== 6) return null;

  const year = Number(dateDigits.slice(0, 4));
  const month = Number(dateDigits.slice(4, 6));
  const day = Number(dateDigits.slice(6, 8));
  const hour = Number(timeDigits.slice(0, 2));
  const minute = Number(timeDigits.slice(2, 4));
  const second = Number(timeDigits.slice(4, 6));

  if (hour > 23 || minute > 59 || second > 59) return null;

  // KST(UTC+9)를 UTC로 바꿔서 만든다.
  const result = new Date(
    Date.UTC(year, month - 1, day, hour - 9, minute, second),
  );

  // 2월 30일처럼 없는 날짜는 Date가 다음 달로 넘겨 버리므로, 다시 KST로 읽어서 확인한다.
  const kst = new Date(result.getTime() + 9 * 60 * 60 * 1000);
  if (
    kst.getUTCFullYear() !== year ||
    kst.getUTCMonth() !== month - 1 ||
    kst.getUTCDate() !== day
  ) {
    return null;
  }

  return result;
}

// 실측(2026-12-01)에서 확인한 유형 코드. 코드표 API는 서비스 종료 가능성이 있어서 직접 둔다.
const TYPE_BY_ACC_TYPE: Record<string, RoadIncidentType> = {
  A01: 'ACCIDENT', // 사고
  A02: 'ACCIDENT', // 차량 고장
  A04: 'CONSTRUCTION', // 공사
  A10: 'RALLY_EVENT', // 집회·행사
};

// 모르는 코드가 오면 문장 속 단어로 한 번 더 판단한다. 앞에 있는 분류가 우선이다.
const TYPE_KEYWORDS: ReadonlyArray<[RoadIncidentType, readonly string[]]> = [
  ['ACCIDENT', ['사고', '고장', '추돌']],
  ['CONSTRUCTION', ['공사']],
  ['RALLY_EVENT', ['집회', '행진', '시위', '행사', '축제', '마라톤']],
];

/** 유형 코드 → 문장 키워드 → ETC 순서로 분류한다. */
export function classifyRoadIncidentType(
  accType: string,
  accInfo: string,
): RoadIncidentType {
  const byCode = TYPE_BY_ACC_TYPE[accType.trim().toUpperCase()];
  if (byCode) return byCode;

  for (const [type, keywords] of TYPE_KEYWORDS) {
    if (keywords.some((keyword) => accInfo.includes(keyword))) {
      return type;
    }
  }
  return 'ETC';
}

/** row 하나를 RoadIncident로 바꾼다. id·발생 시각·좌표 중 하나라도 못 쓰면 null. */
export function normalizeAccInfoRow(row: AccInfoRow): RoadIncident | null {
  if (!row.accId) return null;

  const startedAt = parseKstDateTime(row.occrDate, row.occrTime);
  if (!startedAt) return null;

  // 해제 예정 시각은 비어 있을 수 있다. 날짜가 없으면 null로 둔다.
  const expectedClearAt = row.expClrDate
    ? parseKstDateTime(row.expClrDate, row.expClrTime)
    : null;

  const coordinate = tmToWgs84(Number(row.grs80tmX), Number(row.grs80tmY));
  if (!coordinate) return null;

  // 원문 줄바꿈(&#13;)은 \n으로 살려 둔다. 장소·통제 줄을 나눌 때 쓴다.
  const description = normalizeIncidentText(row.accInfo);

  return {
    accId: row.accId,
    accType: row.accType,
    accDtype: row.accDtype,
    type: classifyRoadIncidentType(row.accType, description),
    description,
    // 실측에서 link_id가 0으로 오는 건이 있어 그때는 도로명 조회를 하지 않는다.
    linkId: row.linkId && row.linkId !== '0' ? row.linkId : null,
    lat: coordinate.lat,
    lng: coordinate.lng,
    startedAt,
    expectedClearAt,
  };
}

/** 발생 시각 ≤ now ≤ 해제 예정 시각이면 진행 중. 해제 예정 시각이 없으면 진행 중으로 본다. */
export function isRoadIncidentActive(
  incident: Pick<RoadIncident, 'startedAt' | 'expectedClearAt'>,
  now: Date,
): boolean {
  if (incident.startedAt.getTime() > now.getTime()) return false;
  if (
    incident.expectedClearAt &&
    incident.expectedClearAt.getTime() < now.getTime()
  ) {
    return false;
  }
  return true;
}
