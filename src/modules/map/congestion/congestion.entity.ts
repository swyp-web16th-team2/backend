// 지도 탭 혼잡도(FEAT-024)에서 쓰는 타입. 서울시 실시간 도시데이터(citydata_ppltn) 기준.

export const CONGESTION_LEVELS = [
  'RELAXED',
  'NORMAL',
  'SLIGHTLY_CROWDED',
  'CROWDED',
] as const;

export type CongestionLevel = (typeof CONGESTION_LEVELS)[number];

/** 서울시 API에서 받은 한 장소의 현재 혼잡도. */
export interface AreaCongestionReading {
  areaCode: string;
  level: CongestionLevel;
  message: string | null;
  populationMin: number | null;
  populationMax: number | null;
  /** 서울시가 측정한 시각(PPLTN_TIME, KST). */
  measuredAt: Date;
}

/** DB에 저장된 혼잡도(우리가 가져온 시각 포함). */
export interface StoredAreaCongestion extends AreaCongestionReading {
  collectedAt: Date;
}

/** 지도 API에 넘겨줄 혼잡도. 확정 장소와 가장 가까운 혼잡도 장소 기준이다. */
export interface NearbyCongestion {
  areaCode: string;
  areaName: string;
  /** 확정 장소에서 혼잡도 장소 중심까지 직선거리(m). */
  distanceM: number;
  level: CongestionLevel;
  message: string | null;
  populationMin: number | null;
  populationMax: number | null;
  measuredAt: Date;
  /** 서울시 호출이 실패해서 이전 기록을 대신 보여주는 중이면 true (프론트는 'measuredAt 기준' 표시). */
  isStale: boolean;
}
