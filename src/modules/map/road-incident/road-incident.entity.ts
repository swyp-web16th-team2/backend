// 지도 탭 도로통제(FEAT-024)에서 쓰는 도메인 타입.
// TOPIS 실시간 돌발 정보(AccInfo) 한 건을 우리 서비스 기준으로 정리한 모양이다.

export const ROAD_INCIDENT_TYPES = [
  'ACCIDENT',
  'CONSTRUCTION',
  'RALLY_EVENT',
  'ETC',
] as const;

export type RoadIncidentType = (typeof ROAD_INCIDENT_TYPES)[number];

export interface RoadIncident {
  /** TOPIS acc_id. 같은 돌발 건을 다시 수집해도 이 값으로 구분한다. */
  accId: string;
  /** TOPIS 돌발 유형 코드(예: A01). 원본 보관용. */
  accType: string;
  /** TOPIS 돌발 세부 유형 코드(예: 01B01). 원본 보관용. */
  accDtype: string;
  /** 지도에 보여 줄 분류. */
  type: RoadIncidentType;
  /** acc_info 문장(줄마다 공백 정리, 줄바꿈은 \n). */
  description: string;
  /** TOPIS 표준 링크 ID. 비어 있거나 0이면 null. */
  linkId: string | null;
  /** 링크 정보의 도로명. 아직 못 찾았으면 null. */
  roadName?: string | null;
  /** 링크 정보의 구간 시작 지점 이름. */
  startNodeName?: string | null;
  /** 링크 정보의 구간 끝 지점 이름. */
  endNodeName?: string | null;
  lat: number;
  lng: number;
  /** 발생 시각(KST로 받은 값을 Date로 변환). */
  startedAt: Date;
  /** 해제 예정 시각. TOPIS가 비워 두면 null. */
  expectedClearAt: Date | null;
}

/** 서울시 링크 정보(LinkInfo)에서 찾은 도로명과 구간. */
export interface RoadLinkInfo {
  roadName: string | null;
  startNodeName: string | null;
  endNodeName: string | null;
}

/** DB에 저장된 도로통제(마지막 수집 시각 포함). */
export interface StoredRoadIncident extends RoadIncident {
  lastSeenAt: Date;
}

export interface RoadIncidentCollectResult {
  /** 지금 진행 중인 돌발 건. */
  incidents: RoadIncident[];
  /** TOPIS가 알려 준 전체 건수(list_total_count). */
  totalCount: number;
  /** 좌표·시간이 잘못돼서 버린 건수. */
  skippedCount: number;
  /** 아직 시작 전이거나 이미 해제된 건수. */
  inactiveCount: number;
}
