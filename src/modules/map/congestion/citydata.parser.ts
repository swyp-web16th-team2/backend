import type {
  AreaCongestionReading,
  CongestionLevel,
} from './congestion.entity.js';

/** 서울시 열린데이터광장이 정상 외 결과를 돌려줬을 때 던진다. */
export class CitydataApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CitydataApiError';
  }
}

const LEVEL_BY_LABEL: Record<string, CongestionLevel> = {
  여유: 'RELAXED',
  보통: 'NORMAL',
  '약간 붐빔': 'SLIGHTLY_CROWDED',
  붐빔: 'CROWDED',
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toInt(value: unknown): number | null {
  const parsed = Number.parseInt(text(value), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** "2026-12-09 10:50"(KST)를 Date로 바꾼다. 형식이 다르면 null. */
export function parseCitydataTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const result = new Date(Date.UTC(y, mo - 1, d, h - 9, mi));
  const kst = new Date(result.getTime() + 9 * 60 * 60 * 1000);
  if (
    kst.getUTCFullYear() !== y ||
    kst.getUTCMonth() !== mo - 1 ||
    kst.getUTCDate() !== d ||
    h > 23 ||
    mi > 59
  ) {
    return null;
  }
  return result;
}

/**
 * citydata_ppltn JSON 응답을 혼잡도로 바꾼다.
 * 결과 코드가 정상(INFO-000)이 아니거나 혼잡도 단계·측정 시각을 읽을 수 없으면 CitydataApiError.
 */
export function parseCitydataResponse(body: unknown): AreaCongestionReading {
  const root = (body ?? {}) as Record<string, unknown>;
  const result = (root.RESULT ?? {}) as Record<string, unknown>;
  const code = text(result['RESULT.CODE']);
  if (code !== 'INFO-000') {
    throw new CitydataApiError(
      code || 'UNKNOWN',
      text(result['RESULT.MESSAGE']) ||
        '도시데이터 응답 결과 코드가 올바르지 않습니다.',
    );
  }

  const rows = root['SeoulRtd.citydata_ppltn'];
  const row = (Array.isArray(rows) ? rows[0] : undefined) as
    Record<string, unknown> | undefined;
  const areaCode = text(row?.AREA_CD);
  const level = LEVEL_BY_LABEL[text(row?.AREA_CONGEST_LVL)];
  const measuredAt = parseCitydataTime(text(row?.PPLTN_TIME));

  if (!areaCode || !level || !measuredAt) {
    throw new CitydataApiError(
      'INVALID_ROW',
      '도시데이터 응답에서 혼잡도를 읽지 못했습니다.',
    );
  }

  return {
    areaCode,
    level,
    message: text(row?.AREA_CONGEST_MSG) || null,
    populationMin: toInt(row?.AREA_PPLTN_MIN),
    populationMax: toInt(row?.AREA_PPLTN_MAX),
    measuredAt,
  };
}
