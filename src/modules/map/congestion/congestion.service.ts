import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { databaseUrl } from '../../../db/database-url.js';
import type { LatLngPoint } from '../common/geo.js';
import { AreaCongestionRepository } from './area-congestion.repository.js';
import { CitydataClient } from './citydata.client.js';
import { parseCitydataResponse } from './citydata.parser.js';
import type {
  NearbyCongestion,
  StoredAreaCongestion,
} from './congestion.entity.js';
import { findNearestArea } from './nearest-area.js';
import { SEOUL_AREAS } from './seoul-areas.data.js';

/** 이 시간 안에 가져온 혼잡도는 서울시를 다시 부르지 않고 그대로 쓴다(서울시 갱신 주기 5분). */
export const CONGESTION_FRESH_MS = 10 * 60 * 1000;
/** 서울시 호출이 실패했을 때 이 시간 안의 기록이면 대신 보여준다. 더 오래되면 '정보 없음'. */
export const CONGESTION_STALE_FALLBACK_MS = 60 * 60 * 1000;
/** 이보다 오래된 혼잡도 기록은 지운다. */
export const CONGESTION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 확정 장소 주변 혼잡도를 필요할 때만 가져오고 DB에 잠깐 저장해 둔다(캐시).
 * 120곳을 주기적으로 모두 부르면 하루 1만 회가 넘어서, 지도 조회가 들어온 장소만 부른다.
 */
@Injectable()
export class CongestionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CongestionService.name);

  constructor(
    private readonly repository: AreaCongestionRepository,
    private readonly client: CitydataClient,
  ) {}

  /** 서버가 뜰 때 혼잡도 장소 목록을 DB에 맞춘다. 실패해도 서버는 계속 뜬다. */
  async onApplicationBootstrap(): Promise<void> {
    if (!databaseUrl()) return;
    try {
      await this.repository.upsertAreas(SEOUL_AREAS);
    } catch (error) {
      this.logger.error(
        `혼잡도 장소 목록 저장 실패: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * 기준 좌표와 가장 가까운 혼잡도 장소(2km 이내)의 현재 혼잡도.
   * 근처에 장소가 없거나 혼잡도를 가져올 수 없으면 null(프론트는 '혼잡도 정보 없음' 표시).
   */
  async getNearby(
    point: LatLngPoint,
    now: Date = new Date(),
  ): Promise<NearbyCongestion | null> {
    const nearest = findNearestArea(point, SEOUL_AREAS);
    if (!nearest) return null;

    const latest = await this.repository.findLatest(nearest.area.code);
    const result =
      latest &&
      now.getTime() - latest.collectedAt.getTime() < CONGESTION_FRESH_MS
        ? { congestion: latest, isStale: false }
        : await this.refresh(nearest.area.code, latest, now);
    if (!result) return null;
    const { congestion, isStale } = result;

    return {
      areaCode: nearest.area.code,
      areaName: nearest.area.name,
      distanceM: nearest.distanceM,
      level: congestion.level,
      message: congestion.message,
      populationMin: congestion.populationMin,
      populationMax: congestion.populationMax,
      measuredAt: congestion.measuredAt,
      isStale,
    };
  }

  /** 서울시에서 새로 가져와 저장한다. 실패하면 1시간 안의 이전 기록을 대신 쓴다. */
  private async refresh(
    areaCode: string,
    previous: StoredAreaCongestion | null,
    now: Date,
  ): Promise<{ congestion: StoredAreaCongestion; isStale: boolean } | null> {
    try {
      const reading = parseCitydataResponse(
        await this.client.fetchArea(areaCode),
      );
      const saved = await this.repository.save(reading, now);
      await this.repository.deleteMeasuredBefore(
        new Date(now.getTime() - CONGESTION_RETENTION_MS),
      );
      return { congestion: saved, isStale: false };
    } catch (error) {
      this.logger.warn(
        `혼잡도 조회 실패(${areaCode}): ${error instanceof Error ? error.message : String(error)}`,
      );
      if (
        previous &&
        now.getTime() - previous.collectedAt.getTime() <
          CONGESTION_STALE_FALLBACK_MS
      ) {
        return { congestion: previous, isStale: true };
      }
      return null;
    }
  }
}
