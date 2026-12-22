import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoadIncidentCollectorService } from './road-incident-collector.service.js';
import type { RoadIncident } from './road-incident.entity.js';
import type { RoadIncidentRepository } from './road-incident.repository.js';
import type { RoadLinkResolver } from './road-link.resolver.js';
import {
  ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES,
  ROAD_INCIDENT_FIRST_SYNC_DELAY_MS,
  ROAD_INCIDENT_RETENTION_MS,
  ROAD_INCIDENT_RETRY_DELAY_MS,
  ROAD_INCIDENT_SYNC_INTERVAL_MS,
  RoadIncidentSyncService,
} from './road-incident-sync.service.js';

const incident: RoadIncident = {
  accId: '981200',
  accType: 'A01',
  accDtype: '01B01',
  type: 'ACCIDENT',
  description: '세종대로 추돌사고',
  linkId: '1220000100',
  lat: 37.5663,
  lng: 126.9779,
  startedAt: new Date('2026-12-01T00:30:00.000Z'),
  expectedClearAt: null,
};

function createService() {
  const collect = vi.fn().mockResolvedValue({
    incidents: [incident],
    totalCount: 3,
    skippedCount: 1,
    inactiveCount: 1,
  });
  const upsertMany = vi.fn().mockResolvedValue(1);
  const attach = vi.fn(async (items: RoadIncident[]) =>
    items.map((item) => ({ ...item, roadName: '세종대로' })),
  );
  const deleteSeenBefore = vi.fn().mockResolvedValue(0);
  const service = new RoadIncidentSyncService(
    { collect } as unknown as RoadIncidentCollectorService,
    { upsertMany, deleteSeenBefore } as unknown as RoadIncidentRepository,
    { attach } as unknown as RoadLinkResolver,
  );
  return { service, collect, upsertMany, deleteSeenBefore, attach };
}

describe('RoadIncidentSyncService', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function startWithTimers() {
    vi.useFakeTimers();
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('SEOUL_OPENAPI_KEY', 'test-key');
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const created = createService();
    created.service.onModuleInit();
    return { ...created, warn, error };
  }

  it('syncOnce는 수집 결과를 저장하고 보관 기간이 지난 건을 정리한다', async () => {
    const { service, collect, upsertMany, deleteSeenBefore } = createService();
    const now = new Date('2026-12-08T12:00:00.000Z');

    await service.syncOnce(now);

    expect(collect).toHaveBeenCalledWith(now);
    expect(upsertMany).toHaveBeenCalledWith(
      [{ ...incident, roadName: '세종대로' }],
      now,
    );
    expect(deleteSeenBefore).toHaveBeenCalledWith(
      new Date(now.getTime() - ROAD_INCIDENT_RETENTION_MS),
    );
  });

  it('도로명 조회가 실패해도 도로명 없이 저장은 계속한다', async () => {
    const { service, upsertMany, attach } = createService();
    attach.mockRejectedValueOnce(new Error('LinkInfo down'));
    const now = new Date('2026-12-08T12:00:00.000Z');

    await service.syncOnce(now);

    expect(upsertMany).toHaveBeenCalledWith([incident], now);
  });

  it('서버가 뜨면 잠시 후 첫 수집을 하고 이후 주기마다 반복하며, 종료 후에는 멈춘다', async () => {
    vi.useFakeTimers();
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('SEOUL_OPENAPI_KEY', 'test-key');
    const { service, collect } = createService();

    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_FIRST_SYNC_DELAY_MS - 1);
    expect(collect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(collect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_SYNC_INTERVAL_MS);
    expect(collect).toHaveBeenCalledTimes(2);

    await service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_SYNC_INTERVAL_MS * 3);
    expect(collect).toHaveBeenCalledTimes(2);
  });

  it('수집이 실패하면 30초 뒤 한 번 재시도하고, 성공하면 다시 10분 주기로 돌아간다', async () => {
    const { service, collect, warn, error } = startWithTimers();
    collect.mockRejectedValueOnce(new Error('AccInfo TimeoutError'));

    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_FIRST_SYNC_DELAY_MS);
    expect(collect).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_RETRY_DELAY_MS);
    expect(collect).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_SYNC_INTERVAL_MS - 1);
    expect(collect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(collect).toHaveBeenCalledTimes(3);

    expect(error).not.toHaveBeenCalled();
    await service.onModuleDestroy();
  });

  it('재시도까지 실패한 주기가 3번 이어질 때부터 ERROR를 남기고, 그 전에는 WARN만 남긴다', async () => {
    const { service, collect, warn, error } = startWithTimers();
    collect.mockRejectedValue(new Error('AccInfo TimeoutError'));

    // 첫 주기: 첫 시도 + 30초 뒤 재시도
    await vi.advanceTimersByTimeAsync(
      ROAD_INCIDENT_FIRST_SYNC_DELAY_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
    );
    // 다음 주기들
    for (let i = 1; i < ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES; i += 1) {
      expect(error).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(
        ROAD_INCIDENT_SYNC_INTERVAL_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
      );
    }

    expect(collect).toHaveBeenCalledTimes(
      ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES * 2,
    );
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toContain('3주기 연속');
    expect(warn).toHaveBeenCalledTimes(
      ROAD_INCIDENT_ERROR_AFTER_FAILED_CYCLES * 2 - 1,
    );
    await service.onModuleDestroy();
  });

  it('성공하면 연속 실패 횟수가 초기화된다', async () => {
    const { service, collect, error } = startWithTimers();
    const fail = new Error('AccInfo TimeoutError');
    // 2주기 실패(각 2번) → 성공 → 다시 2주기 실패: 3주기 연속이 아니라서 ERROR 없음
    collect
      .mockRejectedValueOnce(fail)
      .mockRejectedValueOnce(fail)
      .mockRejectedValueOnce(fail)
      .mockRejectedValueOnce(fail)
      .mockResolvedValueOnce({
        incidents: [],
        totalCount: 0,
        skippedCount: 0,
        inactiveCount: 0,
      })
      .mockRejectedValue(fail);

    await vi.advanceTimersByTimeAsync(
      ROAD_INCIDENT_FIRST_SYNC_DELAY_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
    );
    await vi.advanceTimersByTimeAsync(
      ROAD_INCIDENT_SYNC_INTERVAL_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
    );
    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_SYNC_INTERVAL_MS); // 성공
    await vi.advanceTimersByTimeAsync(
      ROAD_INCIDENT_SYNC_INTERVAL_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
    );
    await vi.advanceTimersByTimeAsync(
      ROAD_INCIDENT_SYNC_INTERVAL_MS + ROAD_INCIDENT_RETRY_DELAY_MS,
    );

    expect(collect).toHaveBeenCalledTimes(9);
    expect(error).not.toHaveBeenCalled();
    await service.onModuleDestroy();
  });

  it.each([
    ['DATABASE_URL', { DATABASE_URL: '', SEOUL_OPENAPI_KEY: 'test-key' }],
    [
      'SEOUL_OPENAPI_KEY',
      { DATABASE_URL: 'postgresql://localhost/test', SEOUL_OPENAPI_KEY: '' },
    ],
  ])('%s가 없으면 수집을 시작하지 않는다', async (_name, env) => {
    vi.useFakeTimers();
    vi.stubEnv('DATABASE_URL', env.DATABASE_URL);
    vi.stubEnv('SEOUL_OPENAPI_KEY', env.SEOUL_OPENAPI_KEY);
    const { service, collect } = createService();

    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(ROAD_INCIDENT_SYNC_INTERVAL_MS * 2);

    expect(collect).not.toHaveBeenCalled();
  });
});
