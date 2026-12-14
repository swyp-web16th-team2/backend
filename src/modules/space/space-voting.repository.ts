import { randomUUID } from 'node:crypto';
import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../db/prisma.service.js';
import {
  COMPLETED_INPUT_FILTER,
  MIN_MEMBERS_TO_START_VOTING,
} from './space-inputs.entity.js';
import { AUTO_VOTING_DELAY_MS } from './space-share.entity.js';
import {
  canOpenVoting,
  MIN_BALLOTS_TO_CLOSE,
  countCandidateVotes,
  summarizeVoting,
  votingDeadline,
  type MeetingCandidates,
  type VotingCloseResult,
  type VotingStartResult,
  votingSelectionLimit,
} from './space-voting.entity.js';

import { areSamePlaceIdentity } from './space-place-normalize.js';
import {
  type PreparedRecommendations,
  type RecommendationInput,
  recommendationInputVersion,
  recommendationLimit,
} from './space-recommendation.entity.js';

function recommendationInputs(
  rows: {
    profileId: string;
    startingPointLat: number | null;
    startingPointLng: number | null;
    tastes: string[];
  }[],
): RecommendationInput[] {
  return rows.flatMap((row) =>
    row.startingPointLat === null || row.startingPointLng === null
      ? []
      : [
          {
            profileId: row.profileId,
            latitude: row.startingPointLat,
            longitude: row.startingPointLng,
            tastes: row.tastes,
          },
        ],
  );
}

const inputSelect = {
  profileId: true,
  startingPointLat: true,
  startingPointLng: true,
  tastes: true,
} as const;

const candidateSelect = {
  id: true,
  sourceType: true,
  aiCategory: true,
  aiReason: true,
  aiBasis: true,
  name: true,
  category: true,
  address: true,
  subwayLine: true,
  latitude: true,
  longitude: true,
  externalPlaceId: true,
} as const;

function assertVotingHost(ownerProfileId: string | null, profileId: string) {
  if (ownerProfileId !== profileId) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'HOST_ONLY_ACTION',
      '모임장만 수행할 수 있습니다.',
    );
  }
}

const candidateOrder = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

@Injectable()
export class SpaceVotingRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  @Transactional<TransactionalAdapterPrisma<PrismaService>>({
    isolationLevel: 'RepeatableRead',
  })
  async findLatestCandidates(
    spaceId: string,
    profileId: string,
  ): Promise<MeetingCandidates | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        votingStartedAt: true,
        votingEndsAt: true,
        votingEndedAt: true,
        confirmedCandidateId: true,
        votingCandidateTotals: true,
        ballots: { select: { profileId: true, candidateIds: true } },
        space: {
          select: {
            ownerProfileId: true,
            _count: { select: { profiles: true } },
          },
        },
        votingCandidateIds: true,
        votingSelectionLimit: true,
        recommendationStatus: true,
      },
    });
    if (!meeting) return null;

    const candidates = await this.txHost.tx.placeCandidate.findMany({
      where: {
        meetingId: meeting.id,
        // 기존 회차에는 시작 시점 스냅샷이 없을 수 있다.
        ...(meeting.votingSelectionLimit === null
          ? {}
          : { id: { in: meeting.votingCandidateIds } }),
      },
      orderBy: [...candidateOrder],
      select: {
        ...candidateSelect,
        proposedByInputs: {
          orderBy: [{ profile: { joinedAt: 'asc' } }, { profileId: 'asc' }],
          select: { profile: { select: { nickname: true } } },
        },
      },
    });
    const byId = new Map(
      candidates.map((candidate) => [candidate.id, candidate]),
    );
    const orderedCandidates =
      meeting.votingSelectionLimit === null
        ? candidates
        : meeting.votingCandidateIds.flatMap((id) => {
            const candidate = byId.get(id);
            return candidate ? [candidate] : [];
          });
    const votingEndsAt =
      meeting.votingEndsAt ?? votingDeadline(meeting.votingStartedAt);
    const submittedBallotCount = meeting.ballots.length;
    const candidateIds = orderedCandidates.map(({ id }) => id);
    const liveTotals =
      meeting.status === 'VOTING' && !meeting.votingEndedAt
        ? countCandidateVotes(candidateIds, meeting.ballots)
        : null;
    const result = meeting.votingEndedAt
      ? summarizeVoting(
          meeting.votingCandidateIds,
          meeting.votingCandidateTotals,
        )
      : null;
    const closedVoteCounts = new Map(
      result?.candidates.map(({ candidateId, voteCount }) => [
        candidateId,
        voteCount,
      ]) ?? [],
    );
    const leadingIds = new Set(
      liveTotals
        ? summarizeVoting(candidateIds, liveTotals).winningCandidateIds
        : [],
    );
    return {
      spaceId,
      meetingId: meeting.id,
      meetingStatus: meeting.status,
      votingStartedAt: meeting.votingStartedAt,
      votingEndsAt,
      votingEndedAt: meeting.votingEndedAt,
      confirmedCandidateId: meeting.confirmedCandidateId,
      myCandidateIds:
        meeting.ballots.find((ballot) => ballot.profileId === profileId)
          ?.candidateIds ?? [],
      submittedBallotCount,
      allMembersVoted:
        submittedBallotCount > 0 &&
        submittedBallotCount === meeting.space._count.profiles,
      canCloseVoting:
        meeting.status === 'VOTING' &&
        meeting.space.ownerProfileId === profileId &&
        submittedBallotCount >= MIN_BALLOTS_TO_CLOSE &&
        (votingEndsAt === null || new Date() < votingEndsAt),
      result,
      votingSelectionLimit: meeting.votingSelectionLimit,
      recommendationStatus: meeting.recommendationStatus,
      candidates: orderedCandidates.map(
        ({ proposedByInputs, ...candidate }, index) => {
          const proposerNicknames =
            candidate.sourceType === 'USER'
              ? proposedByInputs.map(({ profile }) => profile.nickname)
              : [];
          return {
            ...candidate,
            voteCount:
              liveTotals?.[index] ??
              (result ? (closedVoteCounts.get(candidate.id) ?? 0) : null),
            isLeading: leadingIds.has(candidate.id),
            proposerNicknames,
            proposerCount: proposerNicknames.length,
          };
        },
      ),
    };
  }

  async findRecommendationInputs(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
  ) {
    const manual = hostProfileId !== undefined;
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        expectedMembers: true,
        sharedAt: true,
        space: manual ? { select: { ownerProfileId: true } } : false,
        participantInputs: {
          where: COMPLETED_INPUT_FILTER,
          orderBy: { profileId: 'asc' },
          select: inputSelect,
        },
      },
    });
    if (
      !meeting ||
      meeting.id !== meetingId ||
      meeting.status !== 'COLLECTING' ||
      (manual && meeting.space?.ownerProfileId !== hostProfileId)
    )
      return null;
    return {
      inputs: recommendationInputs(meeting.participantInputs),
      eligible: canOpenVoting(
        meeting,
        meeting.participantInputs.length,
        new Date(),
        manual,
      ),
    };
  }

  async findAutoStartMeetings(now: Date, canGenerateCandidates = false) {
    const deadlineCutoff = new Date(now.getTime() - AUTO_VOTING_DELAY_MS);
    // 재시작 후에도 DB에 남은 시작 조건을 평가한다. 추천이 꺼져 있으면 후보가 있는 회차만 조회한다.
    return this.txHost.tx.$queryRaw<Array<{ id: string; spaceId: string }>>`
      SELECT m.id, m.space_id AS "spaceId"
      FROM "meeting" m
      WHERE m.status = 'COLLECTING'
        AND NOT EXISTS (
          SELECT 1 FROM "meeting" latest
          WHERE latest.space_id = m.space_id AND latest.created_at > m.created_at
        )
        AND (${canGenerateCandidates} OR EXISTS (SELECT 1 FROM "place_candidate" c WHERE c.meeting_id = m.id))
        AND (
          SELECT count(*) FROM "meeting_participant_input" i
          WHERE i.meeting_id = m.id
            AND i.starting_point_completed_at IS NOT NULL
            AND i.taste_completed_at IS NOT NULL
            AND i.place_proposal_completed_at IS NOT NULL
        ) >= CASE WHEN m.shared_at <= ${deadlineCutoff}
          THEN ${MIN_MEMBERS_TO_START_VOTING}
          ELSE GREATEST(m.expected_members, ${MIN_MEMBERS_TO_START_VOTING}) END
      ORDER BY m.created_at, m.id
    `;
  }

  // 호출자는 트랜잭션 안에서 실행한다. 입력 저장과 같은 회차 행 잠금을 사용한다.
  async tryStart(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
    prepared?: PreparedRecommendations,
  ): Promise<VotingStartResult | null> {
    const manual = hostProfileId !== undefined;
    const tx = this.txHost.tx;
    const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "meeting"
      WHERE id = ${meetingId}::uuid AND space_id = ${spaceId}::uuid
      FOR UPDATE
    `;
    const meeting =
      locked &&
      (await tx.meeting.findFirst({
        where: { spaceId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          expectedMembers: true,
          sharedAt: true,
          votingStartedAt: true,
          votingEndsAt: true,
          space: manual ? { select: { ownerProfileId: true } } : false,
        },
      }));
    if (!meeting || meeting.id !== meetingId) {
      if (!manual) return null;
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '현재 모임 회차를 찾을 수 없습니다.',
      );
    }
    if (manual && meeting.space?.ownerProfileId !== hostProfileId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 투표를 시작할 수 있습니다.',
      );
    }
    if (meeting.status !== 'COLLECTING') {
      if (meeting.status === 'VOTING') {
        return {
          votingStartedAt: meeting.votingStartedAt,
          votingEndsAt:
            meeting.votingEndsAt ?? votingDeadline(meeting.votingStartedAt),
          started: false,
        };
      }
      if (!manual) return null;
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_VOTING_START_CLOSED',
        '현재 상태에서는 투표를 시작할 수 없습니다.',
      );
    }

    const participants = await tx.meetingParticipantInput.findMany({
      where: { meetingId, ...COMPLETED_INPUT_FILTER },
      orderBy: { profileId: 'asc' },
      select: inputSelect,
    });
    const now = new Date();
    if (!canOpenVoting(meeting, participants.length, now, manual)) {
      if (!manual) return null;
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NOT_ENOUGH_COMPLETED_INPUTS',
        '입력을 완료한 사람이 2명 이상이어야 합니다.',
      );
    }

    if (
      prepared &&
      prepared.inputVersion !==
        recommendationInputVersion(recommendationInputs(participants))
    ) {
      if (!manual) return null;
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_INPUT_CHANGED',
        '모임원 입력이 바뀌었습니다. 투표 시작을 다시 요청해 주세요.',
      );
    }

    const candidates = await tx.placeCandidate.findMany({
      where: { meetingId },
      orderBy: [...candidateOrder],
      select: candidateSelect,
    });
    const newCandidates: (Prisma.PlaceCandidateCreateManyInput & {
      id: string;
    })[] = [];
    const usedCategories = new Set<string>();
    const limit = recommendationLimit(participants.length);
    for (const candidate of prepared?.candidates ?? []) {
      if (newCandidates.length >= limit) break;
      if (
        candidate.aiCategory === 'COMMON_TASTE' &&
        usedCategories.has(candidate.aiCategory)
      )
        continue;
      if (
        [...candidates, ...newCandidates].some(
          (existing) =>
            existing.externalPlaceId === candidate.id ||
            areSamePlaceIdentity(existing, candidate),
        )
      )
        continue;
      newCandidates.push({
        id: randomUUID(),
        meetingId,
        sourceType: 'AI',
        aiCategory: candidate.aiCategory,
        aiReason: candidate.aiReason,
        aiBasis: candidate.aiBasis,
        externalPlaceId: candidate.id,
        name: candidate.name,
        address: candidate.address,
        category: candidate.category,
        subwayLine: candidate.subwayLine,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
      });
      usedCategories.add(candidate.aiCategory);
    }
    if (newCandidates.length) {
      await tx.placeCandidate.createMany({ data: newCandidates });
    }
    const candidateIds = [...candidates, ...newCandidates].map(({ id }) => id);
    if (candidateIds.length === 0) {
      if (!manual) return null;
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NO_CANDIDATES',
        '투표할 후보가 없습니다. 장소를 직접 제안해 주세요.',
      );
    }

    const votingEndsAt = votingDeadline(now);
    await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'VOTING',
        votingStartedAt: now,
        votingEndsAt,
        recommendationStatus:
          prepared?.status === 'READY' && newCandidates.length < limit
            ? 'PARTIAL'
            : prepared?.status,
        votingParticipantProfileIds: participants.map(
          ({ profileId }) => profileId,
        ),
        votingCandidateIds: candidateIds,
        votingSelectionLimit: votingSelectionLimit(candidateIds.length),
      },
    });
    return { votingStartedAt: now, votingEndsAt, started: true };
  }
  async findAutoCloseMeetings(now: Date) {
    return this.txHost.tx.$queryRaw<Array<{ id: string; spaceId: string }>>`
      SELECT id, space_id AS "spaceId" FROM "meeting"
      WHERE status = 'VOTING'
        AND COALESCE(voting_ends_at, voting_started_at + INTERVAL '48 hours') <= ${now}
    `;
  }

  @Transactional<TransactionalAdapterPrisma<PrismaService>>({
    isolationLevel: 'ReadCommitted',
  })
  async submitBallot(
    spaceId: string,
    meetingId: string,
    profileId: string,
    candidateIds: string[],
  ) {
    const meeting = await this.lockMeeting(spaceId, meetingId);
    const now = new Date();
    const deadline =
      meeting.votingEndsAt ?? votingDeadline(meeting.votingStartedAt);
    if (meeting.status !== 'VOTING' || (deadline !== null && now >= deadline)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NOT_OPEN',
        '투표를 제출할 수 있는 상태가 아닙니다.',
      );
    }

    const tx = this.txHost.tx;
    const profile = await tx.profile.findUnique({
      where: { id_spaceId: { id: profileId, spaceId } },
      select: { joinedAt: true },
    });
    if (
      !profile ||
      (!meeting.votingParticipantProfileIds.includes(profileId) &&
        (meeting.votingStartedAt === null ||
          profile.joinedAt < meeting.votingStartedAt))
    ) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'VOTING_INELIGIBLE_MEMBER',
        '이 회차의 투표 대상이 아닙니다.',
      );
    }

    if (
      meeting.votingSelectionLimit === null ||
      meeting.votingCandidateIds.length === 0
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NO_CANDIDATES',
        '투표할 후보가 없습니다.',
      );
    }
    if (
      candidateIds.length === 0 ||
      candidateIds.length > meeting.votingSelectionLimit ||
      new Set(candidateIds).size !== candidateIds.length ||
      candidateIds.some((id) => !meeting.votingCandidateIds.includes(id))
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_VOTING_SELECTION',
        '현재 회차의 후보를 선택 한도 내에서 중복 없이 선택해 주세요.',
      );
    }
    return tx.meetingBallot.upsert({
      where: { meetingId_profileId: { meetingId, profileId } },
      create: { spaceId, meetingId, profileId, candidateIds, submittedAt: now },
      update: { candidateIds, submittedAt: now },
      select: { meetingId: true, candidateIds: true, submittedAt: true },
    });
  }

  closeVoting(
    spaceId: string,
    meetingId: string,
  ): Promise<VotingCloseResult | null>;
  closeVoting(
    spaceId: string,
    meetingId: string,
    hostProfileId: string,
  ): Promise<VotingCloseResult>;
  @Transactional<TransactionalAdapterPrisma<PrismaService>>({
    isolationLevel: 'ReadCommitted',
  })
  async closeVoting(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
  ): Promise<VotingCloseResult | null> {
    const meeting = await this.lockMeeting(spaceId, meetingId);
    if (hostProfileId !== undefined)
      assertVotingHost(meeting.space.ownerProfileId, hostProfileId);

    if (meeting.status !== 'VOTING') {
      if (hostProfileId === undefined) return null;
      if (!meeting.votingEndedAt) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'VOTING_NOT_OPEN',
          '마감할 수 있는 투표가 없습니다.',
        );
      }
      return {
        changed: false,
        meetingId,
        meetingStatus: meeting.status,
        votingEndedAt: meeting.votingEndedAt,
        result: summarizeVoting(
          meeting.votingCandidateIds,
          meeting.votingCandidateTotals,
        ),
      };
    }

    const now = new Date();
    const deadline =
      meeting.votingEndsAt ?? votingDeadline(meeting.votingStartedAt);
    const expired = deadline !== null && now >= deadline;
    if (hostProfileId === undefined && !expired) return null;

    const tx = this.txHost.tx;
    const ballots = await tx.meetingBallot.findMany({
      where: { meetingId },
      select: { candidateIds: true },
    });
    if (!expired && ballots.length < MIN_BALLOTS_TO_CLOSE) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NOT_ENOUGH_BALLOTS',
        '투표를 제출한 모임원이 2명 이상이어야 합니다.',
      );
    }
    const totals = countCandidateVotes(meeting.votingCandidateIds, ballots);
    await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'VOTE_CLOSED',
        votingEndsAt: deadline,
        votingEndedAt: now,
        votingCandidateTotals: totals,
      },
    });
    return {
      changed: true,
      meetingId,
      meetingStatus: 'VOTE_CLOSED' as const,
      votingEndedAt: now,
      result: summarizeVoting(meeting.votingCandidateIds, totals),
    };
  }

  @Transactional<TransactionalAdapterPrisma<PrismaService>>({
    isolationLevel: 'ReadCommitted',
  })
  async confirmPlace(
    spaceId: string,
    meetingId: string,
    hostProfileId: string,
    candidateId: string,
  ) {
    const meeting = await this.lockMeeting(spaceId, meetingId);
    assertVotingHost(meeting.space.ownerProfileId, hostProfileId);

    if (meeting.confirmedAt && meeting.confirmedCandidateId) {
      return {
        changed: false,
        meetingId,
        meetingStatus: meeting.status,
        candidateId: meeting.confirmedCandidateId,
        confirmedAt: meeting.confirmedAt,
      };
    }
    if (meeting.status !== 'VOTE_CLOSED') {
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NOT_CLOSED',
        '투표가 마감된 뒤 장소를 확정할 수 있습니다.',
      );
    }
    const { winningCandidateIds } = summarizeVoting(
      meeting.votingCandidateIds,
      meeting.votingCandidateTotals,
    );
    if (winningCandidateIds.length === 0) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NO_WINNER',
        '유효한 투표가 없어 확정할 1위 후보가 없습니다.',
      );
    }
    if (!winningCandidateIds.includes(candidateId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VOTING_CANDIDATE_NOT_WINNER',
        '1위 후보만 확정할 수 있습니다.',
      );
    }
    const tx = this.txHost.tx;
    const candidate = await tx.placeCandidate.findUniqueOrThrow({
      where: { id_meetingId: { id: candidateId, meetingId } },
      select: { name: true, address: true, latitude: true, longitude: true },
    });
    const confirmedAt = new Date();
    await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'CONFIRMED',
        confirmedAt,
        confirmedCandidateId: candidateId,
        confirmedPlaceName: candidate.name,
        confirmedPlaceAddress: candidate.address,
        confirmedPlaceLat: candidate.latitude,
        confirmedPlaceLng: candidate.longitude,
      },
    });
    return {
      changed: true,
      meetingId,
      meetingStatus: 'CONFIRMED' as const,
      candidateId,
      confirmedAt,
    };
  }

  // 시작·입력 저장과 같은 회차 잠금을 사용한다. 상태와 표는 잠금 획득 후 읽는다.
  private async lockMeeting(spaceId: string, meetingId: string) {
    const tx = this.txHost.tx;
    const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "meeting" WHERE id = ${meetingId}::uuid AND space_id = ${spaceId}::uuid FOR UPDATE
    `;
    const latest =
      locked &&
      (await tx.meeting.findFirst({
        where: { spaceId },
        orderBy: { createdAt: 'desc' },
        include: { space: { select: { ownerProfileId: true } } },
      }));
    if (!latest || latest.id !== meetingId) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '현재 모임 회차를 찾을 수 없습니다.',
      );
    }
    return latest;
  }
}
