import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type { CollectingSnapshot } from './space-collecting.entity.js';
import {
  computeVotingAutoStartAt,
  type RecordSpaceShareCommand,
  type SpaceShareResult,
} from './space-share.entity.js';

const SHAREABLE_MEETING_STATUSES = new Set<MeetingStatusValue>([
  'COLLECTING',
  'VOTING',
]);

@Injectable()
export class SpaceShareRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async spaceExists(spaceId: string): Promise<boolean> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: spaceId },
      select: { id: true },
    });
    return space !== null;
  }

  async findCollectingSnapshot(
    spaceId: string,
  ): Promise<CollectingSnapshot | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, expectedMembers: true },
    });
    if (!meeting || meeting.status !== 'COLLECTING') {
      return null;
    }

    const [currentMembers, completedMembers] = await Promise.all([
      this.txHost.tx.profile.count({ where: { spaceId } }),
      this.txHost.tx.meetingParticipantInput.count({
        where: {
          meetingId: meeting.id,
          startingPointCompletedAt: { not: null },
          tasteCompletedAt: { not: null },
          placeProposalCompletedAt: { not: null },
        },
      }),
    ]);

    return {
      spaceId,
      meetingId: meeting.id,
      expectedMembers: meeting.expectedMembers,
      currentMembers,
      completedMembers,
    };
  }

  async findMeetingShare(spaceId: string): Promise<SpaceShareResult | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        sharedAt: true,
      },
    });

    if (!meeting) {
      return null;
    }

    return {
      spaceId,
      meetingId: meeting.id,
      sharedAt: meeting.sharedAt,
      votingAutoStartAt: computeVotingAutoStartAt(meeting.sharedAt),
    };
  }

  async recordMeetingShare(
    command: RecordSpaceShareCommand,
  ): Promise<SpaceShareResult | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId: command.spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        sharedAt: true,
      },
    });

    if (!meeting) {
      return null;
    }

    if (!SHAREABLE_MEETING_STATUSES.has(meeting.status as MeetingStatusValue)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_SHARE_CLOSED',
        '이미 투표가 마감된 모임은 초대 링크를 공유할 수 없습니다.',
      );
    }

    let sharedAt = meeting.sharedAt;
    if (
      command.isHost &&
      meeting.status === 'COLLECTING' &&
      meeting.sharedAt === null
    ) {
      await this.txHost.tx.meeting.updateMany({
        where: {
          id: meeting.id,
          status: 'COLLECTING',
          sharedAt: null,
        },
        data: { sharedAt: new Date() },
      });

      const refreshed = await this.txHost.tx.meeting.findUnique({
        where: { id: meeting.id },
        select: { sharedAt: true },
      });
      sharedAt = refreshed?.sharedAt ?? null;
    }

    return {
      spaceId: command.spaceId,
      meetingId: meeting.id,
      sharedAt,
      votingAutoStartAt: computeVotingAutoStartAt(sharedAt),
    };
  }
}
