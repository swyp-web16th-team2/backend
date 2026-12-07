import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type {
  SpaceHistoryItem,
  SpaceHistoryResult,
} from './space-history.entity.js';

export function computeOneYearCutoff(now: Date = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  return cutoff;
}

@Injectable()
export class SpaceHistoryRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async findHistoryBySpaceId(
    spaceId: string,
    now: Date = new Date(),
  ): Promise<SpaceHistoryResult> {
    const cutoff = computeOneYearCutoff(now);

    // 방식 A: 같은 스페이스 멤버라면 가입 시점과 무관하게 최근 1년 내 종료(ENDED) 모임 전체를 조회한다.
    const rows = await this.txHost.tx.meeting.findMany({
      where: {
        spaceId,
        status: 'ENDED',
        confirmedPlaceName: { not: null },
        confirmedPlaceAddress: { not: null },
        confirmedPlaceLat: { not: null },
        confirmedPlaceLng: { not: null },
        OR: [
          { endedAt: { gte: cutoff } },
          { endedAt: null, scheduledAt: { gte: cutoff } },
        ],
      },
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        scheduledAt: true,
        endedAt: true,
        expectedMembers: true,
        confirmedPlaceName: true,
        confirmedPlaceAddress: true,
        confirmedPlaceLat: true,
        confirmedPlaceLng: true,
        _count: {
          select: {
            participantInputs: true,
          },
        },
      },
    });

    const items: SpaceHistoryItem[] = rows.flatMap((row) => {
      if (
        row.confirmedPlaceName === null ||
        row.confirmedPlaceAddress === null ||
        row.confirmedPlaceLat === null ||
        row.confirmedPlaceLng === null
      ) {
        return [];
      }

      return [
        {
          meetingId: row.id,
          name: row.name,
          scheduledAt: row.scheduledAt,
          endedAt: row.endedAt,
          expectedMembers: row.expectedMembers,
          participantCount: row._count.participantInputs,
          confirmedPlace: {
            name: row.confirmedPlaceName,
            address: row.confirmedPlaceAddress,
            latitude: row.confirmedPlaceLat,
            longitude: row.confirmedPlaceLng,
          },
        },
      ];
    });

    return {
      spaceId,
      items,
    };
  }
}
