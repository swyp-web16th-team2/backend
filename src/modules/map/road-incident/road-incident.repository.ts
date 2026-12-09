import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../../db/prisma.service.js';
import type { RoadIncident } from './road-incident.entity.js';

@Injectable()
export class RoadIncidentRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  /**
   * 수집한 도로통제를 acc_id 기준으로 저장한다. 이미 있으면 최신 내용으로 덮어쓰고
   * last_seen_at을 이번 수집 시각으로 바꾼다. 서울 전체가 보통 수십 건이라 건마다 upsert한다.
   */
  async upsertMany(incidents: RoadIncident[], seenAt: Date): Promise<number> {
    for (const incident of incidents) {
      const data = {
        accType: incident.accType,
        accDtype: incident.accDtype,
        type: incident.type,
        description: incident.description,
        latitude: incident.lat,
        longitude: incident.lng,
        startedAt: incident.startedAt,
        expectedClearAt: incident.expectedClearAt,
        lastSeenAt: seenAt,
      };
      await this.txHost.tx.roadIncident.upsert({
        where: { accId: incident.accId },
        create: { accId: incident.accId, ...data },
        update: data,
      });
    }
    return incidents.length;
  }

  /** 마지막으로 수집된 시각이 기준보다 오래된 건(TOPIS 목록에서 사라진 지 오래된 건)을 지운다. */
  async deleteSeenBefore(cutoff: Date): Promise<number> {
    const result = await this.txHost.tx.roadIncident.deleteMany({
      where: { lastSeenAt: { lt: cutoff } },
    });
    return result.count;
  }
}
