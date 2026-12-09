import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import {
  COMPLETED_INPUT_FILTER,
  MIN_MEMBERS_TO_START_VOTING,
} from './space-inputs.entity.js';
import { AUTO_VOTING_DELAY_MS } from './space-share.entity.js';
import {
  canOpenVoting,
  type MeetingCandidates,
  type VotingStartResult,
  votingSelectionLimit,
} from './space-voting.entity.js';

const candidateSelect = {
  id: true,
  sourceType: true,
  aiCategory: true,
  name: true,
  category: true,
  address: true,
  subwayLine: true,
  latitude: true,
  longitude: true,
  externalPlaceId: true,
} as const;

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
  ): Promise<MeetingCandidates | null> {
    const meeting = await this.txHost.tx.meeting.findFirst({
      where: { spaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        votingStartedAt: true,
        votingCandidateIds: true,
        votingSelectionLimit: true,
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
      select: candidateSelect,
    });
    return {
      spaceId,
      meetingId: meeting.id,
      meetingStatus: meeting.status,
      votingStartedAt: meeting.votingStartedAt,
      votingSelectionLimit: meeting.votingSelectionLimit,
      candidates,
    };
  }

  async findAutoStartMeetings(now: Date) {
    const deadlineCutoff = new Date(now.getTime() - AUTO_VOTING_DELAY_MS);
    // 재시작 후에도 DB에 남은 시작 조건을 평가한다. 인원 또는 후보 부족 회차는
    // 작업 대상에서 제외하고 입력 저장 시 다시 평가한다.
    return this.txHost.tx.$queryRaw<Array<{ id: string; spaceId: string }>>`
      SELECT m.id, m.space_id AS "spaceId"
      FROM "meeting" m
      WHERE m.status = 'COLLECTING'
        AND NOT EXISTS (
          SELECT 1 FROM "meeting" latest
          WHERE latest.space_id = m.space_id AND latest.created_at > m.created_at
        )
        AND EXISTS (SELECT 1 FROM "place_candidate" c WHERE c.meeting_id = m.id)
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
          space: { select: { ownerProfileId: true } },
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
    if (manual && meeting.space.ownerProfileId !== hostProfileId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 투표를 시작할 수 있습니다.',
      );
    }
    if (meeting.status !== 'COLLECTING') {
      if (!manual) return null;
      if (meeting.status === 'VOTING') {
        return { votingStartedAt: meeting.votingStartedAt, started: false };
      }
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_VOTING_START_CLOSED',
        '현재 상태에서는 투표를 시작할 수 없습니다.',
      );
    }

    const participants = await tx.meetingParticipantInput.findMany({
      where: { meetingId, ...COMPLETED_INPUT_FILTER },
      orderBy: { profileId: 'asc' },
      select: { profileId: true },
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

    const candidates = await tx.placeCandidate.findMany({
      where: { meetingId },
      orderBy: [...candidateOrder],
      select: { id: true },
    });
    if (candidates.length === 0) {
      if (!manual) return null;
      throw new AppException(
        HttpStatus.CONFLICT,
        'VOTING_NO_CANDIDATES',
        '투표할 후보가 없습니다. 장소를 직접 제안해 주세요.',
      );
    }

    await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: 'VOTING',
        votingStartedAt: now,
        votingParticipantProfileIds: participants.map(
          ({ profileId }) => profileId,
        ),
        votingCandidateIds: candidates.map(({ id }) => id),
        votingSelectionLimit: votingSelectionLimit(candidates.length),
      },
    });
    return { votingStartedAt: now, started: true };
  }
}
