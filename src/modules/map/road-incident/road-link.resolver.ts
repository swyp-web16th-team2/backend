import { Injectable, Logger } from '@nestjs/common';
import type { RoadIncident, RoadLinkInfo } from './road-incident.entity.js';
import { RoadIncidentRepository } from './road-incident.repository.js';
import { TopisLinkInfoClient } from './topis-link-info.client.js';

/** 한 번 수집할 때 LinkInfo를 새로 호출하는 최대 건수. 남은 건은 다음 주기에 채운다. */
export const ROAD_LINK_MAX_LOOKUPS_PER_SYNC = 30;

/**
 * 도로통제 건마다 link_id로 도로명·구간을 붙인다.
 * 링크 정보는 거의 바뀌지 않으니 메모리에 캐시하고, 서버를 다시 켠 뒤에는 DB에 이미 저장된 값을 먼저 쓴다.
 * 조회에 실패해도 도로통제 수집은 계속하고, 그 건만 도로명 없이 저장한다(다음 주기에 다시 시도).
 */
@Injectable()
export class RoadLinkResolver {
  private readonly logger = new Logger(RoadLinkResolver.name);
  /** link_id → 링크 정보. LinkInfo에 없는 link_id는 null로 기억해서 다시 묻지 않는다. */
  private readonly cache = new Map<string, RoadLinkInfo | null>();

  constructor(
    private readonly client: TopisLinkInfoClient,
    private readonly repository: RoadIncidentRepository,
  ) {}

  async attach(incidents: RoadIncident[]): Promise<RoadIncident[]> {
    const linkIds = [
      ...new Set(
        incidents
          .map((incident) => incident.linkId)
          .filter((id): id is string => !!id),
      ),
    ];

    const unknown = linkIds.filter((id) => !this.cache.has(id));
    if (unknown.length > 0) {
      const stored = await this.repository.findLinkInfos(unknown);
      for (const [id, info] of stored) this.cache.set(id, info);
    }

    const toFetch = linkIds
      .filter((id) => !this.cache.has(id))
      .slice(0, ROAD_LINK_MAX_LOOKUPS_PER_SYNC);
    let failed = 0;
    for (const linkId of toFetch) {
      try {
        this.cache.set(linkId, await this.client.fetchLinkInfo(linkId));
      } catch (error) {
        failed += 1;
        // 같은 이유로 계속 실패할 가능성이 커서(키·네트워크 문제) 이번 주기는 여기서 멈춘다.
        if (failed >= 3) {
          this.logger.warn(
            `LinkInfo 조회가 계속 실패해 이번 주기는 중단합니다: ${error instanceof Error ? error.message : String(error)}`,
          );
          break;
        }
      }
    }

    return incidents.map((incident) => {
      const info = incident.linkId ? this.cache.get(incident.linkId) : null;
      return info ? { ...incident, ...info } : incident;
    });
  }
}
