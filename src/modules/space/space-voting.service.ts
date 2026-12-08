import { Transactional } from '@nestjs-cls/transactional';
import {
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { databaseUrl } from '../../db/database-url.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import { SpaceVotingRepository } from './space-voting.repository.js';

const AUTO_START_POLL_INTERVAL_MS = 30_000;

@Injectable()
export class SpaceVotingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SpaceVotingService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private sweep?: Promise<void>;

  constructor(
    private readonly repository: SpaceVotingRepository,
    private readonly collectingGateway: SpaceCollectingGateway,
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
      this.sweep = this.startEligibleMeetings()
        .catch((error: unknown) =>
          this.logger.error('자동 투표 시작 작업 실패', error),
        )
        .finally(() => this.scheduleSweep());
    }, AUTO_START_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  async getCandidates(spaceId: string) {
    const result = await this.repository.findLatestCandidates(spaceId);
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    return result;
  }

  async startManually(
    spaceId: string,
    meetingId: string,
    hostProfileId: string,
  ) {
    const result = await this.startInTransaction(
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
    };
  }

  async startEligibleMeetings(): Promise<void> {
    const meetings = await this.repository.findAutoStartMeetings(new Date());
    for (const { spaceId, id } of meetings) {
      if (this.stopped) return;
      try {
        const result = await this.startInTransaction(spaceId, id);
        if (result?.started) {
          await this.collectingGateway.publishUpdated(
            spaceId,
            'voting_started',
          );
        }
      } catch (error) {
        this.logger.error(`모임 ${id} 자동 투표 시작 실패`, error);
      }
    }
  }

  @Transactional()
  async startInTransaction(
    spaceId: string,
    meetingId: string,
    hostProfileId?: string,
  ) {
    return this.repository.tryStart(spaceId, meetingId, hostProfileId);
  }
}
