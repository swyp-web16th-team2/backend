import { Injectable, Logger } from '@nestjs/common';
import {
  isRoadIncidentActive,
  normalizeAccInfoRow,
  parseAccInfoXml,
} from './acc-info.parser.js';
import type {
  RoadIncident,
  RoadIncidentCollectResult,
} from './road-incident.entity.js';
import { TopisAccInfoClient } from './topis-acc-info.client.js';

/**
 * TOPIS 돌발 정보를 받아서 지금 진행 중인 도로통제 목록을 만든다.
 * 지금은 결과를 반환만 한다. DB 저장(road_incidents)과 스케줄러 연결은
 * 지도 테이블 컨펌 뒤 별도 브랜치에서 붙인다.
 */
@Injectable()
export class RoadIncidentCollectorService {
  private readonly logger = new Logger(RoadIncidentCollectorService.name);

  constructor(private readonly topisClient: TopisAccInfoClient) {}

  async collect(now: Date = new Date()): Promise<RoadIncidentCollectResult> {
    const xml = await this.topisClient.fetchAccInfoXml();
    const { totalCount, rows } = parseAccInfoXml(xml);

    const incidents: RoadIncident[] = [];
    let skippedCount = 0;
    let inactiveCount = 0;

    for (const row of rows) {
      const incident = normalizeAccInfoRow(row);
      if (!incident) {
        skippedCount += 1;
        continue;
      }
      if (!isRoadIncidentActive(incident, now)) {
        inactiveCount += 1;
        continue;
      }
      incidents.push(incident);
    }

    if (totalCount > rows.length) {
      this.logger.warn(
        `AccInfo 전체 ${totalCount}건 중 ${rows.length}건만 받았습니다. 페이지 크기를 확인하세요.`,
      );
    }
    if (skippedCount > 0) {
      this.logger.warn(
        `AccInfo ${skippedCount}건을 좌표·시간 오류로 건너뛰었습니다.`,
      );
    }

    return { incidents, totalCount, skippedCount, inactiveCount };
  }
}
