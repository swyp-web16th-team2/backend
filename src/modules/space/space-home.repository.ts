import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type {
  HomeConfirmedPlace,
  MeetingEndTarget,
  SpaceHomeSnapshot,
} from './space-home.entity.js';

@Injectable()
export class SpaceHomeRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  /** 스페이스 이름·인원과 현재 모임(가장 최근 생성 1건)을 읽는다. 스페이스나 모임이 없으면 null. */
  async findHomeSnapshot(spaceId: string): Promise<SpaceHomeSnapshot | null> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: spaceId },
      select: {
        id: true,
        name: true,
        _count: { select: { profiles: true } },
        meetings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            name: true,
            status: true,
            scheduledAt: true,
            endedAt: true,
            confirmedPlaceName: true,
            confirmedPlaceAddress: true,
            confirmedPlaceLat: true,
            confirmedPlaceLng: true,
          },
        },
      },
    });

    const meeting = space?.meetings[0];
    if (!space || !meeting) {
      return null;
    }

    // 확정 장소 4개 값이 모두 있을 때만 장소로 본다(히스토리 API와 같은 기준).
    const confirmedPlace: HomeConfirmedPlace | null =
      meeting.confirmedPlaceName !== null &&
      meeting.confirmedPlaceAddress !== null &&
      meeting.confirmedPlaceLat !== null &&
      meeting.confirmedPlaceLng !== null
        ? {
            name: meeting.confirmedPlaceName,
            address: meeting.confirmedPlaceAddress,
            latitude: meeting.confirmedPlaceLat,
            longitude: meeting.confirmedPlaceLng,
          }
        : null;

    return {
      spaceId: space.id,
      spaceName: space.name,
      memberCount: space._count.profiles,
      meeting: {
        id: meeting.id,
        name: meeting.name,
        status: meeting.status as MeetingStatusValue,
        scheduledAt: meeting.scheduledAt,
        endedAt: meeting.endedAt,
        confirmedPlace,
      },
    };
  }

  /** 이 스페이스에 속한 모임만 찾는다. 다른 스페이스의 meetingId면 null. */
  async findMeetingInSpace(
    spaceId: string,
    meetingId: string,
  ): Promise<MeetingEndTarget | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { id: meetingId, spaceId },
      select: { id: true, status: true, scheduledAt: true, endedAt: true },
    });

    if (!meeting) {
      return null;
    }

    return {
      id: meeting.id,
      status: meeting.status as MeetingStatusValue,
      scheduledAt: meeting.scheduledAt,
      endedAt: meeting.endedAt,
    };
  }

  /**
   * CONFIRMED 상태일 때만 ENDED로 바꾼다(조건부 업데이트).
   * 동시에 두 번 눌러도 한 번만 반영되고, 반영됐으면 true.
   */
  async markMeetingEnded(
    spaceId: string,
    meetingId: string,
    endedAt: Date,
  ): Promise<boolean> {
    const result = await this.txHost.tx.meeting.updateMany({
      where: { id: meetingId, spaceId, status: 'CONFIRMED' },
      data: { status: 'ENDED', endedAt },
    });
    return result.count === 1;
  }
}
