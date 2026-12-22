import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type { NearbyCongestion } from './congestion/congestion.entity.js';
import type { RoadIncidentType } from './road-incident/road-incident.entity.js';

/** 지도 API가 쓰는 현재 모임(가장 최근 생성 회차) 정보. */
export interface MapMeetingSnapshot {
  meetingId: string;
  status: MeetingStatusValue;
  confirmedPlace: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  } | null;
}

export interface MapRoadIncidentItem {
  accId: string;
  type: RoadIncidentType;
  description: string;
  /** 서울시 링크 정보의 도로명. 못 찾았으면 null. */
  roadName: string | null;
  /** 구간 시작 지점 이름. */
  startNodeName: string | null;
  /** 구간 끝 지점 이름. */
  endNodeName: string | null;
  /** 안내문 첫 줄. */
  title: string | null;
  /** 안내문 "장소 :" 줄. */
  place: string | null;
  /** 안내문 "통제 :" 줄. */
  control: string | null;
  latitude: number;
  longitude: number;
  distanceM: number;
  startedAt: Date;
  expectedClearAt: Date | null;
}

export interface MapRoadControl {
  radiusM: number;
  hasControl: boolean;
  count: number;
  /** 도로통제를 마지막으로 수집한 시각. */
  checkedAt: Date;
  /** 수집이 15분 넘게 멈춰 마지막 수집 목록을 대신 보여주는 중이면 true. */
  isStale: boolean;
  items: MapRoadIncidentItem[];
}

export interface MapResult {
  spaceId: string;
  meetingId: string;
  status: MeetingStatusValue;
  isHost: boolean;
  /** 장소가 확정(CONFIRMED)돼서 지도 정보를 보여줄 수 있는지. */
  available: boolean;
  /** 확정 장소가 서울 안이라 혼잡도·도로통제를 제공하는지. */
  supported: boolean;
  center: MapMeetingSnapshot['confirmedPlace'];
  congestion: NearbyCongestion | null;
  roadControl: MapRoadControl | null;
}
