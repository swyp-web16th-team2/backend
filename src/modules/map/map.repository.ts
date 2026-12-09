import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type { MapMeetingSnapshot } from './map.entity.js';

@Injectable()
export class MapRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  /** 스페이스의 현재 모임(가장 최근 생성 1건). 없으면 null. */
  async findCurrentMeeting(
    spaceId: string,
  ): Promise<MapMeetingSnapshot | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        confirmedPlaceName: true,
        confirmedPlaceAddress: true,
        confirmedPlaceLat: true,
        confirmedPlaceLng: true,
      },
    });
    if (!meeting) return null;

    return {
      meetingId: meeting.id,
      status: meeting.status as MeetingStatusValue,
      confirmedPlace:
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
          : null,
    };
  }
}
