import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { databaseUrl } from '../../../db/database-url.js';
import { ItsEventClient, hasItsApiKey } from './its-event.client.js';
import { normalizeItsEvents } from './its-event.parser.js';
import { RoadIncidentCollectorService } from './road-incident-collector.service.js';
import { RoadIncidentRepository } from './road-incident.repository.js';
import { RoadLinkResolver } from './road-link.resolver.js';

/** 서버가 뜨고 처음 수집할 때까지 기다리는 시간. */
export const ROAD_INCIDENT_FIRST_SYNC_DELAY_MS = 10_000;
/** 수집 주기. 하루 144회라 서울 열린데이터광장 호출 한도에 여유가 있다. */
export const ROAD_INCIDENT_SYNC_INTERVAL_MS = 10 * 60 * 1000;
/** TOPIS 목록에서 사라진 뒤 이 기간이 지나면 DB에서도 지운다. */
export const ROAD_INCIDENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** 수집이 실패하면 다음 주기까지 기다리지 않고 이만큼 뒤에 한 번 더 시도한다. */
export const ROAD_INCIDENT_RETRY_DELAY_MS = 30_000;
/**
 * 재시도까지 실패한 주기가 이 횟수만큼 이어지면 ERROR로 남긴다(그 전에는 WARN).
 * 3주기(약 30분)면 지도에는 아직 마지막 수집 목록이 'checkedAt 기준'으로 보이지만(1시간까지),
 * 그 전에 장애를 알 수 있게 이 시점부터 알린다.
 * 서울 열린데이터광장이 가끔 응답하지 않을 때마다 오류 알림이 울리지 않게 하려는 것.
 */
export const ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES = 3;
/**
 * TOPIS가 재시도까지 실패하면 ITS 국가교통정보센터에서 대신 수집한다(예비 출처).
 * ITS 키는 월 1,000건 한도라 이 간격보다 자주 부르지 않는다(하루 최대 48건).
 */
export const ITS_FALLBACK_MIN_INTERVAL_MS = 30 * 60 * 1000;
/** ITS 예비 수집이 이 시간 안에 성공했으면 지도에 정보가 나오고 있으므로 ERROR 대신 WARN으로 남긴다. */
const ITS_FALLBACK_COVERS_MS = 40 * 60 * 1000;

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
  /** 재시도까지 실패한 주기가 연속으로 몇 번인지. 성공하면 0으로 돌아간다. */
  private failedCycles = 0;
  /** ITS 예비 수집을 마지막으로 시도한 시각과 성공한 시각. */
  private lastItsAttemptAt?: Date;
  private lastItsSuccessAt?: Date;

  constructor(
    private readonly collector: RoadIncidentCollectorService,
    private readonly repository: RoadIncidentRepository,
    private readonly linkResolver: RoadLinkResolver,
    private readonly itsClient: ItsEventClient,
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

  /**
   * TOPIS가 재시도까지 실패한 주기에 ITS에서 서울 범위 돌발상황을 가져와 같은 테이블에 저장한다.
   * ITS_API_KEY가 없거나 마지막 시도 후 30분이 안 지났으면 건너뛴다. 실패해도 예외를 밖으로 던지지 않는다.
   * 저장한 건은 last_seen_at이 이번 시각이라, 지도는 마지막 수집(ITS) 목록만 보여주고 예전 TOPIS 건은 뺀다.
   */
  async syncFromItsIfDue(now: Date): Promise<void> {
    if (!hasItsApiKey()) return;
    if (
      this.lastItsAttemptAt &&
      now.getTime() - this.lastItsAttemptAt.getTime() <
        ITS_FALLBACK_MIN_INTERVAL_MS
    ) {
      return;
    }
    this.lastItsAttemptAt = now;

    try {
      const incidents = normalizeItsEvents(await this.itsClient.fetchEvents());
      const active = incidents.filter(
        (incident) =>
          incident.startedAt.getTime() <= now.getTime() &&
          (!incident.expectedClearAt ||
            incident.expectedClearAt.getTime() >= now.getTime()),
      );
      const saved = await this.repository.upsertMany(active, now);
      this.lastItsSuccessAt = now;
      this.logger.warn(`ITS 예비 수집 완료: 저장 ${saved}건`);
    } catch (error) {
      this.logger.warn(
        `ITS 예비 수집 실패: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private scheduleNext(delayMs: number, isRetry = false): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.runAttempt(isRetry).then((next) =>
        this.scheduleNext(next.delayMs, next.isRetry),
      );
    }, delayMs);
    this.timer.unref();
  }

  /**
   * 한 번 수집을 시도하고 다음 예약을 정한다.
   * - 성공: 다음 주기(10분 뒤)
   * - 주기의 첫 시도 실패: WARN을 남기고 30초 뒤 재시도
   * - 재시도도 실패: 연속 실패 주기를 세고 다음 주기로 넘긴다. 3주기 연속이면 ERROR, 그 전에는 WARN
   */
  private async runAttempt(
    isRetry: boolean,
  ): Promise<{ delayMs: number; isRetry: boolean }> {
    try {
      await this.syncOnce();
      if (this.failedCycles > 0) {
        this.logger.log(
          `도로통제 수집 복구: ${this.failedCycles}주기 연속 실패 후 정상 수집`,
        );
      }
      this.failedCycles = 0;
      return { delayMs: ROAD_INCIDENT_SYNC_INTERVAL_MS, isRetry: false };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);

      if (!isRetry) {
        this.logger.warn(
          `도로통제 수집 실패, ${ROAD_INCIDENT_RETRY_DELAY_MS / 1000}초 뒤 재시도: ${reason}`,
        );
        return { delayMs: ROAD_INCIDENT_RETRY_DELAY_MS, isRetry: true };
      }

      this.failedCycles += 1;
      await this.syncFromItsIfDue(new Date());

      const covered =
        !!this.lastItsSuccessAt &&
        Date.now() - this.lastItsSuccessAt.getTime() < ITS_FALLBACK_COVERS_MS;
      const message = `도로통제 수집 실패(재시도 포함 ${this.failedCycles}주기 연속): ${reason}${covered ? ' / ITS 예비 수집으로 대체 중' : ''}`;
      if (
        this.failedCycles >= ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES &&
        !covered
      ) {
        this.logger.error(message);
      } else {
        this.logger.warn(message);
      }
      return { delayMs: ROAD_INCIDENT_SYNC_INTERVAL_MS, isRetry: false };
    }
  }
}
