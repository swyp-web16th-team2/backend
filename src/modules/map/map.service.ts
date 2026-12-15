import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  boundingBox,
  distanceMeters,
  isInSeoul,
  type LatLngPoint,
} from './common/geo.js';
import { CongestionService } from './congestion/congestion.service.js';
import type { MapResult, MapRoadControl } from './map.entity.js';
import { MapRepository } from './map.repository.js';
import { RoadIncidentRepository } from './road-incident/road-incident.repository.js';
import { parseIncidentText } from './road-incident/road-incident-text.js';

/** 확정 장소에서 이 반경 안의 도로통제만 보여준다. */
export const ROAD_CONTROL_RADIUS_M = 1_000;
/**
 * 도로통제 수집 주기는 10분이다. 마지막 수집이 이보다 오래됐으면 수집이 멈춘 것으로 보고
 * '통제 없음' 대신 '정보 없음'(null)으로 내려 사용자를 잘못 안심시키지 않는다.
 * TOPIS 목록에서 이 시간 넘게 안 보인 건도 해제된 것으로 본다.
 */
export const ROAD_CONTROL_FRESH_MS = 30 * 60 * 1000;

@Injectable()
export class MapService {
  private readonly logger = new Logger(MapService.name);

  constructor(
    private readonly mapRepository: MapRepository,
    private readonly congestionService: CongestionService,
    private readonly roadIncidentRepository: RoadIncidentRepository,
  ) {}

  async getMap(
    spaceId: string,
    isHost: boolean,
    now: Date = new Date(),
  ): Promise<MapResult> {
    const meeting = await this.mapRepository.findCurrentMeeting(spaceId);
    if (!meeting) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }

    const base = {
      spaceId,
      meetingId: meeting.meetingId,
      status: meeting.status,
      isHost,
    };

    // 확정 전(투표 중 등)과 종료 후 공백기에는 지도 데이터 없이 상태만 준다.
    if (meeting.status !== 'CONFIRMED' || !meeting.confirmedPlace) {
      return {
        ...base,
        available: false,
        supported: false,
        center: null,
        congestion: null,
        roadControl: null,
      };
    }

    const center = meeting.confirmedPlace;
    if (!isInSeoul(center)) {
      return {
        ...base,
        available: true,
        supported: false,
        center,
        congestion: null,
        roadControl: null,
      };
    }

    // 혼잡도(외부 호출 가능)와 도로통제(DB 조회)는 서로 상관없어서 동시에 가져온다.
    // 한쪽이 실패해도 다른 쪽은 보여준다(명세: 해당 정보만 '정보 없음' 안내).
    const [congestion, roadControl] = await Promise.all([
      this.congestionService.getNearby(center, now).catch((error: unknown) => {
        this.logger.warn(`혼잡도 조회 실패: ${String(error)}`);
        return null;
      }),
      this.getRoadControl(center, now).catch((error: unknown) => {
        this.logger.warn(`도로통제 조회 실패: ${String(error)}`);
        return null;
      }),
    ]);

    return {
      ...base,
      available: true,
      supported: true,
      center,
      congestion,
      roadControl,
    };
  }

  private async getRoadControl(
    center: LatLngPoint,
    now: Date,
  ): Promise<MapRoadControl | null> {
    const checkedAt = await this.roadIncidentRepository.findLatestSeenAt();
    if (
      !checkedAt ||
      now.getTime() - checkedAt.getTime() > ROAD_CONTROL_FRESH_MS
    ) {
      return null;
    }

    const candidates = await this.roadIncidentRepository.findActiveInBox(
      boundingBox(center, ROAD_CONTROL_RADIUS_M),
      now,
      new Date(now.getTime() - ROAD_CONTROL_FRESH_MS),
    );

    const items = candidates
      .map((incident) => ({
        accId: incident.accId,
        type: incident.type,
        description: incident.description,
        roadName: incident.roadName ?? null,
        startNodeName: incident.startNodeName ?? null,
        endNodeName: incident.endNodeName ?? null,
        ...parseIncidentText(incident.description),
        latitude: incident.lat,
        longitude: incident.lng,
        distanceM: Math.round(
          distanceMeters(center, {
            latitude: incident.lat,
            longitude: incident.lng,
          }),
        ),
        startedAt: incident.startedAt,
        expectedClearAt: incident.expectedClearAt,
      }))
      .filter((item) => item.distanceM <= ROAD_CONTROL_RADIUS_M)
      .sort((a, b) => a.distanceM - b.distanceM);

    return {
      radiusM: ROAD_CONTROL_RADIUS_M,
      hasControl: items.length > 0,
      count: items.length,
      checkedAt,
      items,
    };
  }
}
