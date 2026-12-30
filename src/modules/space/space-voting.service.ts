import { KakaoLocalClient } from '../place/kakao-local.client.js';
import {
  candidateCategoryGroup,
  candidateDisplayAddress,
} from './space-place-normalize.js';
import { Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import {
  HttpStatus,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { databaseUrl } from '../../db/database-url.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import { SpaceVotingRepository } from './space-voting.repository.js';

import { SpaceRecommendationService } from './space-recommendation.service.js';
import {
  candidateSubwayLines,
  type PreparedRecommendations,
} from './space-recommendation.entity.js';

const VOTING_POLL_INTERVAL_MS = 30_000;
const VOTING_START_TRANSACTION_TIMEOUT_MS = 15_000;

@Injectable()
export class SpaceVotingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SpaceVotingService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private sweep?: Promise<void>;

  constructor(
    private readonly repository: SpaceVotingRepository,
    private readonly collectingGateway: SpaceCollectingGateway,
    private readonly kakaoLocal: KakaoLocalClient,
    @Optional() private readonly recommendations?: SpaceRecommendationService,
  ) {}

  onModuleInit(): void {
    if (databaseUrl()) this.scheduleSweep();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.sweep;
  }

  private scheduleSweep(): void {
    if (this.stopped) return;
    // 완료 후 다음 작업을 예약해 한 인스턴스 안에서 작업이 겹치지 않게 한다.
    this.timer = setTimeout(() => {
      this.sweep = this.sweepVoting()
        .catch((error: unknown) =>
          this.logger.error('자동 투표 상태 전환 작업 실패', error),
        )
        .finally(() => this.scheduleSweep());
    }, VOTING_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  async getCandidates(spaceId: string, profileId: string) {
    const result = await this.repository.findLatestCandidates(
      spaceId,
      profileId,
    );
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    const stations = result.candidates.length
      ? await this.recommendations?.loadSubwayStations()
      : undefined;
    const addressLookups = new Map<string, Promise<string | null>>();
    const candidates = await Promise.all(
      result.candidates.map(async (candidate) => {
        const { address, latitude, longitude } = candidate;
        let displayAddress = candidateDisplayAddress(address);
        if (displayAddress === null) {
          const key = `${latitude},${longitude}`;
          let lookup = addressLookups.get(key);
          if (!lookup) {
            lookup = this.kakaoLocal.findLegalDong(latitude, longitude);
            addressLookups.set(key, lookup);
          }
          displayAddress = await lookup;
        }
        return {
          ...candidate,
          categoryGroup: candidateCategoryGroup(candidate.category),
          displayAddress,
          subwayLines: candidateSubwayLines(candidate, stations),
        };
      }),
    );
    return { ...result, candidates };
  }

  async startManually(
    spaceId: string,
    meetingId: string,
    hostProfileId: string,
  ) {
    const result = await this.startWithRecommendations(
      spaceId,
      meetingId,
      hostProfileId,
    );
    if (result?.started) {
      await this.collectingGateway.publishUpdated(spaceId, 'voting_started');
    }
    return {
      spaceId,
      meetingId,
      meetingStatus: 'VOTING' as const,
      votingStartedAt: result?.votingStartedAt ?? null,
      votingEndsAt: result?.votingEndsAt ?? null,
    };
  }

  async submitBallot(
    spaceId: string,
    meetingId: string,
    profileId: string,
    candidateIds: string[],
  ) {
    const ballot = await this.repository.submitBallot(
      spaceId,
      meetingId,
      profileId,
      candidateIds,
    );
    await this.collectingGateway.publishUpdated(spaceId, 'ballot_updated');
    return ballot;
  }

  async closeManually(spaceId: string, meetingId: string, profileId: string) {
    const result = await this.repository.closeVoting(
      spaceId,
      meetingId,
      profileId,
    );
    if (result.changed)
      await this.collectingGateway.publishUpdated(spaceId, 'voting_closed');
    return result;
  }

  async confirmPlace(
    spaceId: string,
    meetingId: string,
    profileId: string,
    candidateId: string,
  ) {
    const result = await this.repository.confirmPlace(
      spaceId,
      meetingId,
      profileId,
      candidateId,
    );
    if (result.changed)
      await this.collectingGateway.publishUpdated(spaceId, 'place_confirmed');
    return result;
  }

  private async sweepVoting() {
    const results = await Promise.allSettled([
      this.startEligibleMeetings(),
      this.closeExpiredMeetings(),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.error('자동 투표 상태 전환 작업 실패', result.reason);
      }
    }
  }

  async closeExpiredMeetings(): Promise<void> {
    const meetings = await this.repository.findAutoCloseMeetings(new Date());
    for (const { spaceId, id } of meetings) {
      if (this.stopped) return;
      try {
        const result = await this.repository.closeVoting(spaceId, id);
        if (result?.changed)
          await this.collectingGateway.publishUpdated(spaceId, 'voting_closed');
      } catch (error) {
        this.logger.error(`모임 ${id} 자동 투표 마감 실패`, error);
      }
    }
  }

  async startEligibleMeetings(): Promise<void> {
    const meetings = await this.repository.findAutoStartMeetings(
      new Date(),
      this.recommendations?.configured,
    );
    for (const { spaceId, id } of meetings) {
      if (this.stopped) return;
      try {
        await this.startAutomatically(spaceId, id);
      } catch (error) {
        this.logger.error(`모임 ${id} 자동 투표 시작 실패`, error);
      }
    }
  }

  async startAutomatically(spaceId: string, meetingId: string) {
    const result = await this.startWithRecommendations(spaceId, meetingId);
    if (result?.started) {
      await this.collectingGateway.publishUpdated(spaceId, 'voting_started');
    }
    return result;
  }

  private async startWithRecommendations(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
  ) {
    const service = this.recommendations;
    if (!service?.configured)
      return this.startInTransaction(spaceId, meetingId, hostProfileId);

    const snapshot = await this.repository.findRecommendationInputs(
      spaceId,
      meetingId,
      hostProfileId,
    );
    if (!snapshot || snapshot.inputs.length < 2)
      return this.startInTransaction(spaceId, meetingId, hostProfileId);
    const preparation = service.prepare(meetingId, snapshot.inputs);
    if (!snapshot.eligible) return null;
    // 외부 API 제한은 추천 서비스에서 적용한다. 외부 호출이 끝날 때
    // 준비 중인 카탈로그 후보를 빈 결과로 먼저 확정하지 않는다.
    const prepared = await preparation;
    return this.startInTransaction(spaceId, meetingId, hostProfileId, prepared);
  }

  @Transactional<TransactionalAdapterPrisma>({
    timeout: VOTING_START_TRANSACTION_TIMEOUT_MS,
  })
  async startInTransaction(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
    prepared?: PreparedRecommendations,
  ) {
    return this.repository.tryStart(
      spaceId,
      meetingId,
      hostProfileId,
      prepared,
    );
  }
}
