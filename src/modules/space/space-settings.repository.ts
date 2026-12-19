import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import {
  toMeetingVotingState,
  type MeetingStatusValue,
} from '../auth/auth.entity.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';
import { PAST_SCHEDULED_AT_REASON } from './dto/space-validation.js';
import type {
  SpaceSettingsResult,
  UpdateSpaceSettingsCommand,
} from './space-settings.entity.js';

@Injectable()
export class SpaceSettingsRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async updateSpaceSettings(
    command: UpdateSpaceSettingsCommand,
  ): Promise<SpaceSettingsResult> {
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
        '모임장만 모임 설정을 변경할 수 있습니다.',
      );
    }

    let latestMeeting = space.meetings[0] ?? null;
    const wantsMeetingUpdate =
      command.meetingName !== undefined || command.scheduledAt !== undefined;

    if (wantsMeetingUpdate) {
      if (!latestMeeting) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          'MEETING_NOT_FOUND',
          '모임 정보를 찾을 수 없습니다.',
        );
      }

      if (latestMeeting.status === 'ENDED') {
        throw new AppException(
          HttpStatus.CONFLICT,
          'MEETING_ALREADY_ENDED',
          '이미 종료된 모임의 이름이나 날짜는 수정할 수 없습니다.',
        );
      }

      if (
        command.scheduledAt !== undefined &&
        command.scheduledAt.getTime() !== latestMeeting.scheduledAt.getTime() &&
        command.scheduledAt.getTime() <= Date.now()
      ) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_ERROR',
          '입력값이 올바르지 않습니다.',
          [{ field: 'scheduledAt', reason: PAST_SCHEDULED_AT_REASON }],
        );
      }
    }

    let nextSpaceName = space.name;
    if (command.spaceName !== undefined) {
      const updatedSpace = await this.txHost.tx.space.update({
        where: { id: space.id },
        data: { name: command.spaceName },
        select: { name: true },
      });
      nextSpaceName = updatedSpace.name;
    }

    if (wantsMeetingUpdate && latestMeeting) {
      latestMeeting = await this.txHost.tx.meeting.update({
        where: { id: latestMeeting.id },
        data: {
          ...(command.meetingName !== undefined
            ? { name: command.meetingName }
            : {}),
          ...(command.scheduledAt !== undefined
            ? { scheduledAt: command.scheduledAt }
            : {}),
        },
      });
    }

    return {
      spaceId: space.id,
      spaceName: nextSpaceName,
      meeting: latestMeeting
        ? {
            id: latestMeeting.id,
            name: latestMeeting.name,
            scheduledAt: latestMeeting.scheduledAt,
            expectedMembers: latestMeeting.expectedMembers,
            currentMembers: space._count.profiles,
            status: latestMeeting.status as MeetingStatusValue,
            createdAt: latestMeeting.createdAt,
            sharedAt: latestMeeting.sharedAt,
            votingAutoStartAt: computeVotingAutoStartAt(latestMeeting.sharedAt),
            ...toMeetingVotingState(latestMeeting),
          }
        : null,
    };
  }
}
