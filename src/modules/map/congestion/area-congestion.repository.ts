import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../../db/prisma.service.js';
import type {
  AreaCongestionReading,
  StoredAreaCongestion,
} from './congestion.entity.js';
import type { SeoulAreaSeed } from './seoul-areas.data.js';

@Injectable()
export class AreaCongestionRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  /**
   * 코드에 들어 있는 혼잡도 장소 목록을 seoul_area 테이블에 맞춘다.
   * 서버가 뜰 때마다 부르므로, 이미 같은 값이 있는 장소는 건너뛰고 새로 생기거나 바뀐 장소만 쓴다.
   */
  async upsertAreas(areas: readonly SeoulAreaSeed[]): Promise<number> {
    const existing = await this.txHost.tx.seoulArea.findMany({
      select: { code: true, name: true, latitude: true, longitude: true },
    });
    const byCode = new Map(existing.map((row) => [row.code, row]));

    let written = 0;
    for (const area of areas) {
      const current = byCode.get(area.code);
      if (
        current &&
        current.name === area.name &&
        current.latitude === area.latitude &&
        current.longitude === area.longitude
      ) {
        continue;
      }
      const data = {
        name: area.name,
        latitude: area.latitude,
        longitude: area.longitude,
      };
      await this.txHost.tx.seoulArea.upsert({
        where: { code: area.code },
        create: { code: area.code, ...data },
        update: data,
      });
      written += 1;
    }
    return written;
  }

  /** 이 장소에 대해 가장 최근에 가져온 혼잡도. 없으면 null. */
  async findLatest(areaCode: string): Promise<StoredAreaCongestion | null> {
    const row = await this.txHost.tx.areaCongestion.findFirst({
      where: { areaCode },
      orderBy: [{ collectedAt: 'desc' }, { measuredAt: 'desc' }],
    });
    if (!row) return null;
    return {
      areaCode: row.areaCode,
      level: row.level,
      message: row.message,
      populationMin: row.populationMin,
      populationMax: row.populationMax,
      measuredAt: row.measuredAt,
      collectedAt: row.collectedAt,
    };
  }

  /**
   * 가져온 혼잡도를 저장한다. 같은 장소·같은 측정 시각이면 새로 넣지 않고 가져온 시각만 갱신한다.
   * (서울시 데이터는 5분 단위라 같은 측정값을 여러 번 받을 수 있다.)
   */
  async save(
    reading: AreaCongestionReading,
    collectedAt: Date,
  ): Promise<StoredAreaCongestion> {
    const data = {
      level: reading.level,
      message: reading.message,
      populationMin: reading.populationMin,
      populationMax: reading.populationMax,
      collectedAt,
    };
    await this.txHost.tx.areaCongestion.upsert({
      where: {
        areaCode_measuredAt: {
          areaCode: reading.areaCode,
          measuredAt: reading.measuredAt,
        },
      },
      create: {
        areaCode: reading.areaCode,
        measuredAt: reading.measuredAt,
        ...data,
      },
      update: data,
    });
    return { ...reading, collectedAt };
  }

  /** 측정 시각이 기준보다 오래된 혼잡도 기록을 지운다. */
  async deleteMeasuredBefore(cutoff: Date): Promise<number> {
    const result = await this.txHost.tx.areaCongestion.deleteMany({
      where: { measuredAt: { lt: cutoff } },
    });
    return result.count;
  }
}
