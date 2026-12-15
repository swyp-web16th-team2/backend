import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { databaseUrl } from '../../../db/database-url.js';
import { RoadIncidentCollectorService } from './road-incident-collector.service.js';
import { RoadIncidentRepository } from './road-incident.repository.js';
import { RoadLinkResolver } from './road-link.resolver.js';

/** 서버가 뜨고 처음 수집할 때까지 기다리는 시간. */
export const ROAD_INCIDENT_FIRST_SYNC_DELAY_MS = 10_000;
/** 수집 주기. 하루 144회라 서울 열린데이터광장 호출 한도에 여유가 있다. */
export const ROAD_INCIDENT_SYNC_INTERVAL_MS = 10 * 60 * 1000;
/** TOPIS 목록에서 사라진 뒤 이 기간이 지나면 DB에서도 지운다. */
export const ROAD_INCIDENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * TOPIS 도로통제를 주기적으로 수집해 DB에 저장한다.
 * 투표 자동 시작(SpaceVotingService)과 같은 방식으로, 한 번 끝나면 다음 작업을 예약해 겹치지 않게 한다.
 * DB 주소나 서울 열린데이터광장 인증키가 없으면 수집을 시작하지 않는다(로컬·테스트에서 외부 호출 방지).
 */
@Injectable()
export class RoadIncidentSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RoadIncidentSyncService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private running?: Promise<void>;

  constructor(
    private readonly collector: RoadIncidentCollectorService,
    private readonly repository: RoadIncidentRepository,
    private readonly linkResolver: RoadLinkResolver,
  ) {}

  onModuleInit(): void {
    if (!databaseUrl() || !process.env.SEOUL_OPENAPI_KEY?.trim()) {
      this.logger.log(
        'DATABASE_URL 또는 SEOUL_OPENAPI_KEY가 없어 도로통제 수집을 시작하지 않습니다.',
      );
      return;
    }
    this.scheduleNext(ROAD_INCIDENT_FIRST_SYNC_DELAY_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /** 한 번 수집해서 저장하고, 오래된 건을 정리한다. 실패하면 로그만 남기고 다음 주기에 다시 시도한다. */
  async syncOnce(now: Date = new Date()): Promise<void> {
    const result = await this.collector.collect(now);
    // 도로명 조회가 실패해도 도로통제 저장은 계속한다.
    const incidents = await this.linkResolver
      .attach(result.incidents)
      .catch((error: unknown) => {
        this.logger.warn(
          `도로명 조회 실패: ${error instanceof Error ? error.message : String(error)}`,
        );
        return result.incidents;
      });
    const saved = await this.repository.upsertMany(incidents, now);
    const deleted = await this.repository.deleteSeenBefore(
      new Date(now.getTime() - ROAD_INCIDENT_RETENTION_MS),
    );
    this.logger.log(
      `도로통제 수집 완료: 저장 ${saved}건, 비활성 ${result.inactiveCount}건, 건너뜀 ${result.skippedCount}건, 정리 ${deleted}건`,
    );
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.syncOnce()
        .catch((error: unknown) =>
          this.logger.error(
            `도로통제 수집 실패: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => this.scheduleNext(ROAD_INCIDENT_SYNC_INTERVAL_MS));
    }, delayMs);
    this.timer.unref();
  }
}
