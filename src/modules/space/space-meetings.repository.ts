import { randomUUID } from 'node:crypto';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import { toCreatedSpaceMeeting } from './space.entity.js';
import {
  NEW_MEETING_ALLOWED_PREVIOUS_STATUSES,
  type CreateSpaceMeetingCommand,
  type CreateSpaceMeetingResult,
} from './space-meetings.entity.js';

@Injectable()
export class SpaceMeetingsRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async createMeetingInSpace(
    command: CreateSpaceMeetingCommand,
  ): Promise<CreateSpaceMeetingResult> {
    await this.txHost.tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "space" WHERE id = ${command.spaceId}::uuid FOR UPDATE
    `;

    const space = await this.txHost.tx.space.findUnique({
      where: { id: command.spaceId },
      include: {
        _count: { select: { profiles: true } },
        meetings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!space) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }

    if (space.ownerProfileId !== command.profileId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 새 모임을 추가할 수 있습니다.',
      );
    }

    const latestMeeting = space.meetings[0] ?? null;
    if (
      latestMeeting &&
      !NEW_MEETING_ALLOWED_PREVIOUS_STATUSES.has(
        latestMeeting.status as MeetingStatusValue,
      )
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_ALREADY_IN_PROGRESS',
        '진행 중인 모임이 있어 새 모임을 추가할 수 없습니다.',
      );
    }

    const expectedMembers =
      command.expectedMembers ??
      latestMeeting?.expectedMembers ??
      Math.max(2, space._count.profiles);

    // 같은 밀리초 내 생성 시에도 모든 latest-meeting 조회(createdAt DESC)가 새 회차를 가리키도록 보장한다.
    const now = new Date();
    const createdAt =
      latestMeeting && now.getTime() <= latestMeeting.createdAt.getTime()
        ? new Date(latestMeeting.createdAt.getTime() + 1)
        : now;

    const meeting = await this.txHost.tx.meeting.create({
      data: {
        id: randomUUID(),
        spaceId: space.id,
        name: command.meetingName,
        scheduledAt: command.scheduledAt,
        expectedMembers,
        status: 'COLLECTING',
        createdAt,
      },
    });

    return {
      spaceId: space.id,
      spaceName: space.name,
      meeting: toCreatedSpaceMeeting(meeting, space._count.profiles),
    };
  }
}
