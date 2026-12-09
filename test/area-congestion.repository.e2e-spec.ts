import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { AreaCongestionRepository } from './../src/modules/map/congestion/area-congestion.repository.js';
import { SEOUL_AREAS } from './../src/modules/map/congestion/seoul-areas.data.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const AREA = 'POI009';
// 다른 데이터와 겹치지 않게 아주 옛날 측정 시각을 쓴다.
const MEASURED_AT = new Date('2001-01-01T01:50:00.000Z');

describe.skipIf(!isLocalDb)('AreaCongestionRepository (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let repository: AreaCongestionRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    repository = moduleRef.get(AreaCongestionRepository);
  });

  afterEach(async () => {
    await prisma.areaCongestion.deleteMany({
      where: { measuredAt: { lt: new Date('2002-01-01T00:00:00.000Z') } },
    });
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it('서버가 뜰 때 혼잡도 장소 목록이 seoul_area에 모두 들어가고, 다시 맞춰도 바뀐 게 없으면 쓰지 않는다', async () => {
    expect(await prisma.seoulArea.count()).toBeGreaterThanOrEqual(
      SEOUL_AREAS.length,
    );
    expect(await repository.upsertAreas(SEOUL_AREAS)).toBe(0);
  });

  it('같은 장소·같은 측정 시각은 한 건으로 갱신되고 최신 기록을 돌려준다', async () => {
    const reading = {
      areaCode: AREA,
      level: 'NORMAL' as const,
      message: '보통',
      populationMin: 44000,
      populationMax: 46000,
      measuredAt: MEASURED_AT,
    };
    await repository.save(reading, new Date('2001-01-01T02:00:00.000Z'));
    await repository.save(
      { ...reading, level: 'CROWDED', message: '붐빔' },
      new Date('2001-01-01T02:05:00.000Z'),
    );

    const rows = await prisma.areaCongestion.findMany({
      where: { areaCode: AREA, measuredAt: MEASURED_AT },
    });
    expect(rows).toHaveLength(1);

    const latest = await repository.findLatest(AREA);
    expect(latest).toMatchObject({ level: 'CROWDED', message: '붐빔' });
  });

  it('측정 시각이 기준보다 오래된 기록만 지운다', async () => {
    await repository.save(
      {
        areaCode: AREA,
        level: 'RELAXED',
        message: null,
        populationMin: null,
        populationMax: null,
        measuredAt: MEASURED_AT,
      },
      new Date('2001-01-01T02:00:00.000Z'),
    );

    await repository.deleteMeasuredBefore(new Date('2001-01-01T03:00:00.000Z'));

    expect(
      await prisma.areaCongestion.count({ where: { measuredAt: MEASURED_AT } }),
    ).toBe(0);
  });
});
