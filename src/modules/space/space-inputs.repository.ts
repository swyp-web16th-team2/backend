import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import type { SpaceInputsSnapshot } from './space-inputs.entity.js';

@Injectable()
export class SpaceInputsRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  /** 3단계를 모두 마친 멤버만 `members`에 담아 반환한다. 모임이 없으면 null. */
  async findLatestSnapshot(
    spaceId: string,
  ): Promise<SpaceInputsSnapshot | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        expectedMembers: true,
        createdAt: true,
        sharedAt: true,
        space: {
          select: {
            ownerProfileId: true,
            _count: { select: { profiles: true } },
          },
        },
        participantInputs: {
          where: {
            startingPointCompletedAt: { not: null },
            tasteCompletedAt: { not: null },
            placeProposalCompletedAt: { not: null },
          },
          select: {
            profileId: true,
            startingPointName: true,
            startingPointCompletedAt: true,
            tasteCompletedAt: true,
            placeProposalCompletedAt: true,
            profile: { select: { nickname: true, photoUrl: true } },
          },
        },
      },
    });
    if (!meeting) {
      return null;
    }

    const members = meeting.participantInputs.flatMap((input) => {
      const stamps = [
        input.startingPointCompletedAt,
        input.tasteCompletedAt,
        input.placeProposalCompletedAt,
      ];
      // where 절이 보장하지만 타입 좁히기를 위해 한 번 더 거른다.
      if (stamps.some((s) => s === null) || input.startingPointName === null) {
        return [];
      }
      return [
        {
          profileId: input.profileId,
          nickname: input.profile.nickname,
          photoUrl: input.profile.photoUrl,
          isHost: input.profileId === meeting.space.ownerProfileId,
          startingPointName: input.startingPointName,
          completedAt: new Date(
            Math.max(...stamps.map((s) => (s as Date).getTime())),
          ),
        },
      ];
    });

    return {
      spaceId,
      meetingId: meeting.id,
      meetingStatus: meeting.status as MeetingStatusValue,
      expectedMembers: meeting.expectedMembers,
      currentMembers: meeting.space._count.profiles,
      createdAt: meeting.createdAt,
      sharedAt: meeting.sharedAt,
      members,
    };
  }
}
