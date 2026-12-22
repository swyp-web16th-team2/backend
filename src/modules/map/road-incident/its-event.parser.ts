import { createHash } from 'node:crypto';
import { parseKstDateTime } from './acc-info.parser.js';
import type { RoadIncident, RoadIncidentType } from './road-incident.entity.js';

// ITS 국가교통정보센터 돌발상황정보(eventInfo) 응답을 RoadIncident로 바꾸는 순수 함수 모음.
// 서울시 TOPIS(AccInfo)가 장애일 때 쓰는 예비 출처다.
//
// 2026-12-22 실측(서울 범위, 85건):
// - 고속도로 63, 기타 11, 시군도 8, 국도 3. 서울 시내 도로(내부순환로, 올림픽대로, 국회대로 등)도 들어온다.
// - 같은 건이 좌표 자릿수만 다르게 두 번씩 오는 경우가 있다.
// - '차량증가/정체'는 통제가 아니라서 뺀다.
// - 서울 시내 건의 message는 `<공사>::도로명::시작지점::끝지점::통제차로::[공사]내용` 형식이다.
// - endDate는 비어 있는 경우가 많다.

/** ITS 응답 item 하나. 모든 값이 문자열로 온다. */
export interface ItsEventItem {
  type?: string;
  eventType?: string;
  eventDetailType?: string;
  startDate?: string;
  endDate?: string;
  coordX?: string;
  coordY?: string;
  linkId?: string;
  roadName?: string;
  roadNo?: string;
  roadDrcType?: string;
  lanesBlockType?: string;
  lanesBlocked?: string;
  message?: string;
}

export class ItsApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ItsApiError';
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** eventInfo JSON을 item 목록으로 바꾼다. resultCode가 0이 아니면 ItsApiError. */
export function parseItsEventResponse(body: unknown): ItsEventItem[] {
  const doc = body as {
    header?: { resultCode?: unknown; resultMsg?: unknown };
    body?: { items?: unknown };
  } | null;
  const code = doc?.header?.resultCode;
  if (code !== 0 && code !== '0') {
    const codeText =
      typeof code === 'number' || typeof code === 'string'
        ? String(code)
        : 'UNKNOWN';
    throw new ItsApiError(
      `RESULT_${codeText}`,
      `ITS eventInfo 결과가 올바르지 않습니다: ${text(doc?.header?.resultMsg) || 'unknown'}`,
    );
  }
  const items = doc?.body?.items;
  return Array.isArray(items) ? (items as ItsEventItem[]) : [];
}

/** YYYYMMDDHHMMSS(KST) → Date. 비었거나 형식이 틀리면 null. */
export function parseItsDateTime(value: string | undefined): Date | null {
  const digits = text(value);
  if (!/^\d{14}$/.test(digits)) return null;
  return parseKstDateTime(digits.slice(0, 8), digits.slice(8, 14));
}

function classify(item: ItsEventItem, content: string): RoadIncidentType {
  const eventType = text(item.eventType);
  if (/집회|행진|시위|행사|축제|마라톤/.test(content)) return 'RALLY_EVENT';
  if (eventType === '공사') return 'CONSTRUCTION';
  if (eventType === '교통사고' || /사고|고장/.test(eventType))
    return 'ACCIDENT';
  return 'ETC';
}

/** 정체 정보는 통제가 아니라서 지도 도로통제에서 뺀다. */
function isCongestionOnly(item: ItsEventItem): boolean {
  return /정체/.test(text(item.eventDetailType));
}

interface ParsedMessage {
  roadName: string | null;
  startNodeName: string | null;
  endNodeName: string | null;
  lanes: string | null;
  content: string | null;
}

/** `<공사>::도로명::시작::끝::차로::내용` 형식을 나눈다. 형식이 아니면 null. */
export function parseItsMessage(message: string): ParsedMessage | null {
  const trimmed = message.trim();
  if (!trimmed.startsWith('<') || !trimmed.includes('::')) return null;
  const parts = trimmed.split('::').map((part) => part.trim());
  const pick = (index: number) => parts[index] || null;
  return {
    roadName: pick(1),
    startNodeName: pick(2),
    endNodeName: pick(3),
    lanes: pick(4),
    content: parts.slice(5).join('::').trim() || null,
  };
}

/**
 * item 하나를 RoadIncident로 바꾼다. 정체이거나 좌표·시작 시각을 못 쓰면 null.
 * ITS에는 고유 ID가 없어서 유형·시작 시각·좌표(소수 셋째 자리, 약 100m)로 ID를 만든다.
 * 같은 건이 좌표 자릿수만 다르게 두 번 오는 경우도 이 ID로 하나가 된다.
 * ITS의 linkId는 TOPIS 링크 ID와 체계가 달라서 linkId는 비워 두고 도로명은 ITS 값을 바로 쓴다.
 */
export function normalizeItsEvent(item: ItsEventItem): RoadIncident | null {
  if (isCongestionOnly(item)) return null;

  const lat = Number(text(item.coordY));
  const lng = Number(text(item.coordX));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat === 0 ||
    lng === 0
  ) {
    return null;
  }

  const startedAt = parseItsDateTime(item.startDate);
  if (!startedAt) return null;
  const expectedClearAt = parseItsDateTime(item.endDate);

  const message = text(item.message);
  const parsed = parseItsMessage(message);
  const content =
    parsed?.content ||
    (parsed ? null : message) ||
    text(item.eventDetailType) ||
    text(item.eventType) ||
    '도로 통제';
  const lanes = parsed?.lanes || text(item.lanesBlocked) || null;

  // parseIncidentText가 제목(첫 줄)과 "통제 :" 줄을 읽을 수 있게 TOPIS 안내문과 같은 모양으로 만든다.
  const description = lanes ? `${content}\n-통제 : ${lanes}` : content;

  const eventType = text(item.eventType) || 'ETC';
  const idSource = [
    eventType,
    text(item.startDate),
    lat.toFixed(3),
    lng.toFixed(3),
  ].join('|');
  const accId = `ITS-${createHash('sha1').update(idSource).digest('hex').slice(0, 16)}`;

  return {
    accId,
    accType: 'ITS',
    accDtype: text(item.eventDetailType) || eventType,
    type: classify(item, content),
    description,
    linkId: null,
    roadName: text(item.roadName) || parsed?.roadName || null,
    startNodeName: parsed?.startNodeName ?? null,
    endNodeName: parsed?.endNodeName ?? null,
    lat,
    lng,
    startedAt,
    expectedClearAt,
  };
}

/** 목록을 정리한다: 정체·잘못된 건을 빼고, 같은 ID는 하나만 남긴다. */
export function normalizeItsEvents(items: ItsEventItem[]): RoadIncident[] {
  const byId = new Map<string, RoadIncident>();
  for (const item of items) {
    const incident = normalizeItsEvent(item);
    if (incident && !byId.has(incident.accId)) {
      byId.set(incident.accId, incident);
    }
  }
  return [...byId.values()];
}
