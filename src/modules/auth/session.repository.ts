import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import {
  toMeetingVotingState,
  toSessionMeetingInputStatus,
  type AuthenticatedSession,
  type MeetingStatusValue,
} from './auth.entity.js';
import { computeVotingAutoStartAt } from '../space/space-share.entity.js';

export interface CreateSessionInput {
  profileId: string;
  tokenHash: string;
  expiresAt: Date;
}

@Injectable()
export class SessionRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async create(input: CreateSessionInput): Promise<void> {
    await this.txHost.tx.session.create({
      data: {
        profileId: input.profileId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });
  }

  async findByTokenHash(
    tokenHash: string,
  ): Promise<AuthenticatedSession | null> {
    const row = await this.txHost.tx.session.findUnique({
      where: { tokenHash },
      include: {
        profile: {
          include: {
            space: {
              include: {
                _count: { select: { profiles: true } },
                meetings: {
                  orderBy: { createdAt: 'desc' },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });

    if (!row) {
      return null;
    }

    const { profile } = row;
    const { space } = profile;
    const meeting = space.meetings[0] ?? null;
    const [myInputRow, myBallotRow] = meeting
      ? await Promise.all([
          this.txHost.tx.meetingParticipantInput.findUnique({
            where: {
              meetingId_profileId: {
                meetingId: meeting.id,
                profileId: profile.id,
              },
            },
            select: {
              startingPointCompletedAt: true,
              tasteCompletedAt: true,
              placeProposalCompletedAt: true,
            },
          }),
          this.txHost.tx.meetingBallot.findUnique({
            where: {
              meetingId_profileId: {
                meetingId: meeting.id,
                profileId: profile.id,
              },
            },
            select: { meetingId: true },
          }),
        ])
      : [null, null];

    return {
      sessionId: row.id,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      profile: {
        id: profile.id,
        spaceId: profile.spaceId,
        nickname: profile.nickname,
        photoUrl: profile.photoUrl,
        isHost: space.ownerProfileId === profile.id,
        joinedAt: profile.joinedAt,
      },
      space: {
        id: space.id,
        name: space.name,
      },
      latestMeeting: meeting
        ? {
            id: meeting.id,
            name: meeting.name,
            scheduledAt: meeting.scheduledAt,
            expectedMembers: meeting.expectedMembers,
            currentMembers: space._count.profiles,
            status: meeting.status as MeetingStatusValue,
            createdAt: meeting.createdAt,
            sharedAt: meeting.sharedAt,
            votingAutoStartAt: computeVotingAutoStartAt(meeting.sharedAt),
            ...toMeetingVotingState(meeting),
            myInput: toSessionMeetingInputStatus(myInputRow),
            myVoteCompleted: myBallotRow !== null,
          }
        : null,
    };
  }

  async touchSession(
    sessionId: string,
    lastSeenAt: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    const result = await this.txHost.tx.session.updateMany({
      where: {
        id: sessionId,
        expiresAt: { gt: lastSeenAt },
      },
      data: { lastSeenAt, expiresAt },
    });
    return result.count > 0;
  }

  async deleteById(sessionId: string): Promise<void> {
    await this.txHost.tx.session.deleteMany({
      where: { id: sessionId },
    });
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.txHost.tx.session.deleteMany({
      where: { tokenHash },
    });
  }
}
