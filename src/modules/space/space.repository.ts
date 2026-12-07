import { randomUUID } from 'node:crypto';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import {
  type CreatedSpaceWithoutSession,
  MAX_SPACE_MEMBERS,
  type SpaceInvitationInfo,
} from './space.entity.js';

export interface CreateSpaceWithHostInput {
  spaceName: string;
  scheduledAt: Date;
  expectedMembers: number;
  host: {
    nickname: string;
    pinHash: string;
    photoUrl: string | null;
  };
}

@Injectable()
export class SpaceRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async createSpaceWithHostAndMeeting(
    input: CreateSpaceWithHostInput,
  ): Promise<CreatedSpaceWithoutSession> {
    const space = await this.txHost.tx.space.create({
      data: {
        id: randomUUID(),
        name: input.spaceName,
      },
    });

    const hostProfile = await this.txHost.tx.profile.create({
      data: {
        spaceId: space.id,
        nickname: input.host.nickname,
        photoUrl: input.host.photoUrl,
        pinHash: input.host.pinHash,
      },
    });

    await this.txHost.tx.space.update({
      where: { id: space.id },
      data: { ownerProfileId: hostProfile.id },
    });

    const meeting = await this.txHost.tx.meeting.create({
      data: {
        id: randomUUID(),
        spaceId: space.id,
        name: input.spaceName,
        scheduledAt: input.scheduledAt,
        expectedMembers: input.expectedMembers,
        status: 'COLLECTING',
      },
    });

    return {
      spaceId: space.id,
      spaceName: space.name,
      meeting: {
        id: meeting.id,
        name: meeting.name,
        scheduledAt: meeting.scheduledAt,
        expectedMembers: meeting.expectedMembers,
        currentMembers: 1,
        status: meeting.status as MeetingStatusValue,
      },
      profile: {
        id: hostProfile.id,
        nickname: hostProfile.nickname,
        photoUrl: hostProfile.photoUrl,
        isHost: true,
      },
    };
  }

  async findSpaceInfoById(roomId: string): Promise<SpaceInvitationInfo | null> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: roomId },
      include: {
        ownerProfile: { select: { nickname: true } },
        _count: { select: { profiles: true } },
        meetings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!space || !space.ownerProfile) {
      return null;
    }

    const latestMeeting = space.meetings[0];
    if (!latestMeeting) {
      return null;
    }

    const currentMembers = space._count.profiles;

    return {
      spaceId: space.id,
      spaceName: space.name,
      hostNickname: space.ownerProfile.nickname,
      meeting: {
        id: latestMeeting.id,
        name: latestMeeting.name,
        scheduledAt: latestMeeting.scheduledAt,
        expectedMembers: latestMeeting.expectedMembers,
        currentMembers,
        // expectedMembers는 목표 인원일 뿐 입장 상한은 공간 정원(8명)이므로 MAX_SPACE_MEMBERS 기준으로 판단한다.
        isFull: currentMembers >= MAX_SPACE_MEMBERS,
        status: latestMeeting.status as MeetingStatusValue,
      },
    };
  }
}
