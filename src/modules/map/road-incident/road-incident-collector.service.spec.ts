import { vi } from 'vitest';
import { accInfoXml, NO_DATA_XML, SAMPLE_ROWS } from './acc-info.fixture.js';
import { TopisApiError } from './acc-info.parser.js';
import { RoadIncidentCollectorService } from './road-incident-collector.service.js';
import type { TopisAccInfoClient } from './topis-acc-info.client.js';

function serviceReturning(xml: string) {
  const client = {
    fetchAccInfoXml: vi.fn().mockResolvedValue(xml),
  } as unknown as TopisAccInfoClient;
  return new RoadIncidentCollectorService(client);
}

describe('RoadIncidentCollectorService', () => {
  // 2026-12-01 10:00 KST
  const now = new Date('2026-12-01T01:00:00.000Z');

  it('진행 중인 건만 모으고 버린 건수와 비활성 건수를 센다', async () => {
    const lateRally = SAMPLE_ROWS.unknownCodeRally.replace(
      '<occr_time>0800</occr_time>',
      '<occr_time>1500</occr_time>',
    );
    const service = serviceReturning(
      accInfoXml([
        SAMPLE_ROWS.accident,
        SAMPLE_ROWS.longConstruction,
        lateRally, // 15:00 시작이라 아직 진행 전
        SAMPLE_ROWS.noCoordinate, // 좌표 없음
      ]),
    );

    const result = await service.collect(now);

    expect(result.totalCount).toBe(4);
    expect(result.incidents.map((incident) => incident.accId)).toEqual([
      '981200',
      '975511',
    ]);
    expect(result.incidents.map((incident) => incident.type)).toEqual([
      'ACCIDENT',
      'CONSTRUCTION',
    ]);
    expect(result.skippedCount).toBe(1);
    expect(result.inactiveCount).toBe(1);
  });

  it('데이터가 없으면 빈 결과를 돌려준다', async () => {
    const result = await serviceReturning(NO_DATA_XML).collect(now);

    expect(result).toEqual({
      incidents: [],
      totalCount: 0,
      skippedCount: 0,
      inactiveCount: 0,
    });
  });

  it('TOPIS 호출이 실패하면 에러를 그대로 올린다(스케줄러가 로그를 남기고 다음 주기에 재시도)', async () => {
    const client = {
      fetchAccInfoXml: vi
        .fn()
        .mockRejectedValue(new TopisApiError('HTTP_500', 'down')),
    } as unknown as TopisAccInfoClient;
    const service = new RoadIncidentCollectorService(client);

    await expect(service.collect(now)).rejects.toBeInstanceOf(TopisApiError);
  });
});
