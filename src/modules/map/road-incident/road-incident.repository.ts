import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../../db/prisma.service.js';
import type { LatLngBox } from '../common/geo.js';
import type {
  RoadIncident,
  RoadLinkInfo,
  StoredRoadIncident,
} from './road-incident.entity.js';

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
        linkId: incident.linkId,
        latitude: incident.lat,
        longitude: incident.lng,
        startedAt: incident.startedAt,
        expectedClearAt: incident.expectedClearAt,
        lastSeenAt: seenAt,
        // 도로명을 이번에 못 찾았으면(조회 실패 등) 기존 값을 지우지 않는다.
        ...(incident.roadName !== undefined && {
          roadName: incident.roadName,
          startNodeName: incident.startNodeName ?? null,
          endNodeName: incident.endNodeName ?? null,
        }),
      };
      await this.txHost.tx.roadIncident.upsert({
        where: { accId: incident.accId },
        create: { accId: incident.accId, ...data },
        update: data,
      });
    }
    return incidents.length;
  }

  /** 이미 도로명을 찾아 둔 link_id의 링크 정보. 서버를 다시 켠 뒤 LinkInfo를 다시 부르지 않으려고 쓴다. */
  async findLinkInfos(linkIds: string[]): Promise<Map<string, RoadLinkInfo>> {
    const result = new Map<string, RoadLinkInfo>();
    if (linkIds.length === 0) return result;
    const rows = await this.txHost.tx.roadIncident.findMany({
      where: { linkId: { in: linkIds }, roadName: { not: null } },
      select: {
        linkId: true,
        roadName: true,
        startNodeName: true,
        endNodeName: true,
      },
    });
    for (const row of rows) {
      if (!row.linkId) continue;
      result.set(row.linkId, {
        roadName: row.roadName,
        startNodeName: row.startNodeName,
        endNodeName: row.endNodeName,
      });
    }
    return result;
  }

  /** 마지막으로 수집된 시각이 기준보다 오래된 건(TOPIS 목록에서 사라진 지 오래된 건)을 지운다. */
  async deleteSeenBefore(cutoff: Date): Promise<number> {
    const result = await this.txHost.tx.roadIncident.deleteMany({
      where: { lastSeenAt: { lt: cutoff } },
    });
    return result.count;
  }

  /** 가장 최근에 수집된 시각. 수집이 한 번도 안 됐으면 null. */
  async findLatestSeenAt(): Promise<Date | null> {
    const row = await this.txHost.tx.roadIncident.findFirst({
      orderBy: { lastSeenAt: 'desc' },
      select: { lastSeenAt: true },
    });
    return row?.lastSeenAt ?? null;
  }

  /**
   * 사각형 범위 안에서 지금 진행 중인 통제(발생 ≤ now ≤ 해제 예정, 해제 예정 없음 포함)를 찾는다.
   * TOPIS 목록에서 사라진 건(last_seen_at이 seenAfter보다 오래됨)은 해제된 것으로 보고 뺀다.
   */
  async findActiveInBox(
    box: LatLngBox,
    now: Date,
    seenAfter: Date,
  ): Promise<StoredRoadIncident[]> {
    const rows = await this.txHost.tx.roadIncident.findMany({
      where: {
        latitude: { gte: box.minLatitude, lte: box.maxLatitude },
        longitude: { gte: box.minLongitude, lte: box.maxLongitude },
        startedAt: { lte: now },
        lastSeenAt: { gte: seenAfter },
        OR: [{ expectedClearAt: null }, { expectedClearAt: { gte: now } }],
      },
    });
    return rows.map((row) => ({
      accId: row.accId,
      accType: row.accType,
      accDtype: row.accDtype,
      type: row.type,
      description: row.description,
      linkId: row.linkId,
      roadName: row.roadName,
      startNodeName: row.startNodeName,
      endNodeName: row.endNodeName,
      lat: row.latitude,
      lng: row.longitude,
      startedAt: row.startedAt,
      expectedClearAt: row.expectedClearAt,
      lastSeenAt: row.lastSeenAt,
    }));
  }
}
