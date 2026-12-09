import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import type { MeetingStatusValue } from '../auth/auth.entity.js';
import { COMPLETED_INPUT_FILTER } from './space-inputs.entity.js';
import type {
  MyInputProposedPlace,
  MyInputResult,
  MyInputStartingPoint,
  ProposedPlaceInput,
  UpsertMyInputCommand,
} from './space-my-input.entity.js';
import { areSamePlaceIdentity } from './space-place-normalize.js';
import { SpaceVotingRepository } from './space-voting.repository.js';

interface LatestMeetingRow {
  id: string;
  status: string;
  expectedMembers: number;
}

@Injectable()
export class SpaceMyInputRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
    private readonly votingRepository: SpaceVotingRepository,
  ) {}

  async findMyInputByProfile(
    spaceId: string,
    profileId: string,
  ): Promise<MyInputResult | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        expectedMembers: true,
      },
    });

    if (!meeting) {
      return null;
    }

    return this.loadMyInputResult(spaceId, meeting, profileId);
  }

  async lockMeetingAndUpsertMyInput(
    command: UpsertMyInputCommand,
  ): Promise<MyInputResult> {
    // 동일 모임 회차의 후보 생성·고아 후보 정리·완료 인원 집계를 직렬화하기 위해 최신 모임 행을 잠근다.
    const [lockedMeeting] = await this.txHost.tx.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT id
      FROM "meeting"
      WHERE space_id = ${command.spaceId}::uuid
      ORDER BY created_at DESC
      LIMIT 1
      FOR UPDATE
    `;

    const meeting =
      lockedMeeting &&
      (await this.txHost.tx.meeting.findUnique({
        where: { id: lockedMeeting.id },
        select: {
          id: true,
          status: true,
          expectedMembers: true,
        },
      }));

    if (!meeting) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }

    if (meeting.status !== 'COLLECTING') {
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_INPUT_CLOSED',
        '투표가 시작되었거나 종료된 모임에서는 입력을 수정할 수 없습니다.',
      );
    }

    const previousInput =
      await this.txHost.tx.meetingParticipantInput.findUnique({
        where: {
          meetingId_profileId: {
            meetingId: meeting.id,
            profileId: command.profileId,
          },
        },
        select: { proposedCandidateId: true },
      });

    const nextCandidateId = command.proposedPlace
      ? await this.resolveOrCreateUserCandidate(
          meeting.id,
          command.profileId,
          command.proposedPlace,
        )
      : null;

    const now = new Date();
    await this.txHost.tx.meetingParticipantInput.upsert({
      where: {
        meetingId_profileId: {
          meetingId: meeting.id,
          profileId: command.profileId,
        },
      },
      create: {
        spaceId: command.spaceId,
        meetingId: meeting.id,
        profileId: command.profileId,
        startingPointName: command.startingPoint.name,
        startingPointAddress: command.startingPoint.address,
        startingPointLat: command.startingPoint.latitude,
        startingPointLng: command.startingPoint.longitude,
        startingPointCompletedAt: now,
        tastes: command.tastes,
        tasteCompletedAt: now,
        proposedCandidateId: nextCandidateId,
        placeProposalSkipped: nextCandidateId === null,
        placeProposalCompletedAt: now,
      },
      update: {
        startingPointName: command.startingPoint.name,
        startingPointAddress: command.startingPoint.address,
        startingPointLat: command.startingPoint.latitude,
        startingPointLng: command.startingPoint.longitude,
        startingPointCompletedAt: now,
        tastes: command.tastes,
        tasteCompletedAt: now,
        proposedCandidateId: nextCandidateId,
        placeProposalSkipped: nextCandidateId === null,
        placeProposalCompletedAt: now,
      },
    });

    const previousCandidateId = previousInput?.proposedCandidateId ?? null;
    if (previousCandidateId && previousCandidateId !== nextCandidateId) {
      await this.txHost.tx.placeCandidate.deleteMany({
        where: {
          id: previousCandidateId,
          meetingId: meeting.id,
          sourceType: 'USER',
          proposedByInputs: { none: {} },
        },
      });
    }

    const voting = await this.votingRepository.tryStart(
      command.spaceId,
      meeting.id,
    );
    if (voting?.started) meeting.status = 'VOTING';

    return this.loadMyInputResult(command.spaceId, meeting, command.profileId);
  }

  private async resolveOrCreateUserCandidate(
    meetingId: string,
    profileId: string,
    place: ProposedPlaceInput,
  ): Promise<string> {
    if (place.externalPlaceId) {
      const existingByExternalId =
        await this.txHost.tx.placeCandidate.findUnique({
          where: {
            meetingId_externalPlaceId: {
              meetingId,
              externalPlaceId: place.externalPlaceId,
            },
          },
          select: { id: true },
        });
      if (existingByExternalId) {
        return existingByExternalId.id;
      }

      // externalPlaceId가 없는 후보가 먼저 생성된 뒤 같은 장소가 externalPlaceId를 달고 들어와도
      // 기존 null-ID 후보와 이름·주소가 같으면 재사용해 중복 후보 생성을 막는다.
      const nullIdCandidates = await this.txHost.tx.placeCandidate.findMany({
        where: {
          meetingId,
          sourceType: 'USER',
          externalPlaceId: null,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          address: true,
        },
      });
      const matchedNullCandidate = nullIdCandidates.find((candidate) =>
        areSamePlaceIdentity(candidate, place),
      );
      if (matchedNullCandidate) {
        return matchedNullCandidate.id;
      }

      // 트랜잭션 안에서 유니크 충돌 예외를 잡으면 Postgres 트랜잭션이 중단되므로 skipDuplicates로 우회한다.
      await this.txHost.tx.placeCandidate.createMany({
        data: [
          {
            meetingId,
            sourceType: 'USER',
            name: place.name,
            category: place.category,
            address: place.address,
            subwayLine: place.subwayLine,
            latitude: place.latitude,
            longitude: place.longitude,
            externalPlaceId: place.externalPlaceId,
            createdByProfileId: profileId,
          },
        ],
        skipDuplicates: true,
      });

      const existing = await this.txHost.tx.placeCandidate.findUnique({
        where: {
          meetingId_externalPlaceId: {
            meetingId,
            externalPlaceId: place.externalPlaceId,
          },
        },
        select: { id: true },
      });

      if (!existing) {
        throw new Error('Failed to resolve PlaceCandidate by externalPlaceId');
      }
      return existing.id;
    }

    // externalPlaceId가 없더라도 lockMeetingAndUpsertMyInput의 meeting FOR UPDATE 잠금 아래에서
    // 동일 모임의 기존 USER 후보와 이름·주소(공백·대소문자 정규화)가 같으면 1개 후보로 묶는다.
    const existingUserCandidates = await this.txHost.tx.placeCandidate.findMany(
      {
        where: {
          meetingId,
          sourceType: 'USER',
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          address: true,
          externalPlaceId: true,
        },
      },
    );

    const identityMatches = existingUserCandidates.filter((candidate) =>
      areSamePlaceIdentity(candidate, place),
    );
    const matched =
      identityMatches.find((candidate) => candidate.externalPlaceId === null) ??
      identityMatches[0];
    if (matched) {
      return matched.id;
    }

    const created = await this.txHost.tx.placeCandidate.create({
      data: {
        meetingId,
        sourceType: 'USER',
        name: place.name,
        category: place.category,
        address: place.address,
        subwayLine: place.subwayLine,
        latitude: place.latitude,
        longitude: place.longitude,
        externalPlaceId: null,
        createdByProfileId: profileId,
      },
      select: { id: true },
    });

    return created.id;
  }

  private async loadMyInputResult(
    spaceId: string,
    meeting: LatestMeetingRow,
    profileId: string,
  ): Promise<MyInputResult> {
    const [inputRow, completedMembers] = await Promise.all([
      this.txHost.tx.meetingParticipantInput.findUnique({
        where: {
          meetingId_profileId: {
            meetingId: meeting.id,
            profileId,
          },
        },
        include: {
          proposedCandidate: {
            select: {
              id: true,
              name: true,
              category: true,
              address: true,
              subwayLine: true,
              latitude: true,
              longitude: true,
              externalPlaceId: true,
            },
          },
        },
      }),
      this.txHost.tx.meetingParticipantInput.count({
        where: {
          meetingId: meeting.id,
          ...COMPLETED_INPUT_FILTER,
        },
      }),
    ]);

    const startingPoint: MyInputStartingPoint | null =
      inputRow &&
      inputRow.startingPointName !== null &&
      inputRow.startingPointAddress !== null &&
      inputRow.startingPointLat !== null &&
      inputRow.startingPointLng !== null &&
      inputRow.startingPointCompletedAt !== null
        ? {
            name: inputRow.startingPointName,
            address: inputRow.startingPointAddress,
            latitude: inputRow.startingPointLat,
            longitude: inputRow.startingPointLng,
            completedAt: inputRow.startingPointCompletedAt,
          }
        : null;

    const proposedPlace: MyInputProposedPlace | null =
      inputRow?.proposedCandidate
        ? {
            candidateId: inputRow.proposedCandidate.id,
            name: inputRow.proposedCandidate.name,
            category: inputRow.proposedCandidate.category,
            address: inputRow.proposedCandidate.address,
            subwayLine: inputRow.proposedCandidate.subwayLine,
            latitude: inputRow.proposedCandidate.latitude,
            longitude: inputRow.proposedCandidate.longitude,
            externalPlaceId: inputRow.proposedCandidate.externalPlaceId,
          }
        : null;

    const completed = Boolean(
      inputRow?.startingPointCompletedAt &&
      inputRow?.tasteCompletedAt &&
      inputRow?.placeProposalCompletedAt,
    );

    return {
      spaceId,
      meetingId: meeting.id,
      meetingStatus: meeting.status as MeetingStatusValue,
      completed,
      startingPoint,
      tastes: inputRow?.tastes ?? [],
      tasteCompletedAt: inputRow?.tasteCompletedAt ?? null,
      proposedPlace,
      placeProposalSkipped: inputRow?.placeProposalSkipped ?? false,
      placeProposalCompletedAt: inputRow?.placeProposalCompletedAt ?? null,
      progress: {
        expectedMembers: meeting.expectedMembers,
        completedMembers,
      },
    };
  }
}
