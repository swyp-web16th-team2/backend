import { randomUUID } from 'node:crypto';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import {
  toMeetingVotingState,
  toSessionMeetingInputStatus,
  type MeetingStatusValue,
} from '../auth/auth.entity.js';
import { computeVotingAutoStartAt } from './space-share.entity.js';
import {
  type CreatedSpaceWithoutSession,
  MAX_SPACE_MEMBERS,
  type MemberAuthLookupResult,
  type SpaceInvitationInfo,
  type SpaceProfilesResult,
} from './space.entity.js';

export interface JoinSpaceMemberInput {
  roomId: string;
  nickname: string;
  pinHash: string;
  photoUrl: string | null;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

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
        createdAt: meeting.createdAt,
        sharedAt: meeting.sharedAt,
        votingAutoStartAt: computeVotingAutoStartAt(meeting.sharedAt),
        ...toMeetingVotingState(meeting),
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
        createdAt: latestMeeting.createdAt,
        sharedAt: latestMeeting.sharedAt,
        votingAutoStartAt: computeVotingAutoStartAt(latestMeeting.sharedAt),
        ...toMeetingVotingState(latestMeeting),
      },
    };
  }

  async findProfilesBySpaceId(
    roomId: string,
  ): Promise<SpaceProfilesResult | null> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: roomId },
      select: {
        id: true,
        ownerProfileId: true,
        profiles: {
          orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            nickname: true,
            photoUrl: true,
            joinedAt: true,
          },
        },
      },
    });

    if (!space) {
      return null;
    }

    return {
      spaceId: space.id,
      profiles: space.profiles.map((profile) => ({
        id: profile.id,
        nickname: profile.nickname,
        photoUrl: profile.photoUrl,
        isHost: space.ownerProfileId === profile.id,
        joinedAt: profile.joinedAt,
      })),
    };
  }

  async findProfileNicknamesBySpaceId(
    roomId: string,
  ): Promise<string[] | null> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: roomId },
      select: {
        id: true,
        profiles: {
          select: { nickname: true },
        },
      },
    });

    if (!space) {
      return null;
    }

    return space.profiles.map((profile) => profile.nickname);
  }

  async lockSpaceAndJoinMember(
    input: JoinSpaceMemberInput,
  ): Promise<CreatedSpaceWithoutSession> {
    // 동시 참가 요청이 8명 정원을 넘기지 않도록 해당 space 행을 트랜잭션 종료 시점까지 잠근다.
    await this.txHost.tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "space" WHERE id = ${input.roomId}::uuid FOR UPDATE
    `;

    const space = await this.txHost.tx.space.findUnique({
      where: { id: input.roomId },
      include: {
        _count: { select: { profiles: true } },
        meetings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!space || !space.meetings[0]) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }

    const latestMeeting = space.meetings[0];

    if (space._count.profiles >= MAX_SPACE_MEMBERS) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'SPACE_FULL',
        '모임 인원이 가득 찼습니다.',
      );
    }

    const existingNickname = await this.txHost.tx.profile.findFirst({
      where: { spaceId: space.id, nickname: input.nickname },
      select: { id: true },
    });
    if (existingNickname) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'NICKNAME_TAKEN',
        '이미 사용 중인 닉네임입니다.',
      );
    }

    let createdProfile: {
      id: string;
      nickname: string;
      photoUrl: string | null;
    };
    try {
      createdProfile = await this.txHost.tx.profile.create({
        data: {
          spaceId: space.id,
          nickname: input.nickname,
          photoUrl: input.photoUrl,
          pinHash: input.pinHash,
        },
        select: {
          id: true,
          nickname: true,
          photoUrl: true,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'NICKNAME_TAKEN',
          '이미 사용 중인 닉네임입니다.',
        );
      }
      throw error;
    }

    return {
      spaceId: space.id,
      spaceName: space.name,
      meeting: {
        id: latestMeeting.id,
        name: latestMeeting.name,
        scheduledAt: latestMeeting.scheduledAt,
        expectedMembers: latestMeeting.expectedMembers,
        currentMembers: space._count.profiles + 1,
        status: latestMeeting.status as MeetingStatusValue,
        createdAt: latestMeeting.createdAt,
        sharedAt: latestMeeting.sharedAt,
        votingAutoStartAt: computeVotingAutoStartAt(latestMeeting.sharedAt),
        ...toMeetingVotingState(latestMeeting),
      },
      profile: {
        id: createdProfile.id,
        nickname: createdProfile.nickname,
        photoUrl: createdProfile.photoUrl,
        isHost: false,
      },
    };
  }

  async findMemberAuthById(
    roomId: string,
    profileId: string,
  ): Promise<MemberAuthLookupResult> {
    const space = await this.txHost.tx.space.findUnique({
      where: { id: roomId },
      include: {
        _count: { select: { profiles: true } },
        meetings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        profiles: {
          where: { id: profileId },
          take: 1,
          select: {
            id: true,
            spaceId: true,
            nickname: true,
            photoUrl: true,
            pinHash: true,
          },
        },
      },
    });

    if (!space || !space.meetings[0]) {
      return { spaceFound: false };
    }

    const member = space.profiles[0];
    if (!member) {
      return { spaceFound: true, member: null };
    }

    const latestMeeting = space.meetings[0];
    const [myInputRow, myBallotRow] = await Promise.all([
      this.txHost.tx.meetingParticipantInput.findUnique({
        where: {
          meetingId_profileId: {
            meetingId: latestMeeting.id,
            profileId: member.id,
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
            meetingId: latestMeeting.id,
            profileId: member.id,
          },
        },
        select: { meetingId: true },
      }),
    ]);

    return {
      spaceFound: true,
      member: {
        id: member.id,
        spaceId: member.spaceId,
        spaceName: space.name,
        nickname: member.nickname,
        photoUrl: member.photoUrl,
        pinHash: member.pinHash,
        isHost: space.ownerProfileId === member.id,
        meeting: {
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
          myInput: toSessionMeetingInputStatus(myInputRow),
          myVoteCompleted: myBallotRow !== null,
        },
      },
    };
  }
}
