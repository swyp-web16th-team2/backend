import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/db/prisma.service.js';
import type { RoadIncident } from './../src/modules/map/road-incident/road-incident.entity.js';
import { RoadIncidentRepository } from './../src/modules/map/road-incident/road-incident.repository.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const TEST_ACC_PREFIX = 'e2e-road-';

function incident(accId: string, overrides: Partial<RoadIncident> = {}) {
  return {
    accId: `${TEST_ACC_PREFIX}${accId}`,
    accType: 'A04',
    accDtype: '04B01',
    type: 'CONSTRUCTION',
    description: '강남대로 하수관 공사로 부분 통제',
    linkId: '1230029600',
    lat: 37.4979,
    lng: 127.0276,
    startedAt: new Date('2026-11-20T00:30:00.000Z'),
    expectedClearAt: new Date('2030-05-31T09:00:00.000Z'),
    ...overrides,
  } satisfies RoadIncident;
}

describe.skipIf(!isLocalDb)('RoadIncidentRepository (e2e)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let repository: RoadIncidentRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    repository = moduleRef.get(RoadIncidentRepository);
  });

  afterEach(async () => {
    await prisma.roadIncident.deleteMany({
      where: { accId: { startsWith: TEST_ACC_PREFIX } },
    });
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it('acc_id 기준으로 저장하고, 다시 수집되면 내용과 last_seen_at을 갱신한다', async () => {
    const firstSeen = new Date('2026-12-08T03:00:00.000Z');
    const secondSeen = new Date('2026-12-08T03:10:00.000Z');

    await repository.upsertMany([incident('a')], firstSeen);
    await repository.upsertMany(
      [incident('a', { description: '공사 구간 확대로 2개 차로 통제' })],
      secondSeen,
    );

    const rows = await prisma.roadIncident.findMany({
      where: { accId: { startsWith: TEST_ACC_PREFIX } },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      accId: `${TEST_ACC_PREFIX}a`,
      type: 'CONSTRUCTION',
      description: '공사 구간 확대로 2개 차로 통제',
      latitude: 37.4979,
      longitude: 127.0276,
      lastSeenAt: secondSeen,
      expectedClearAt: new Date('2030-05-31T09:00:00.000Z'),
    });
  });

  it('도로명을 저장하고, 다음 수집에서 도로명을 못 찾아도 기존 값을 지우지 않는다', async () => {
    const road = {
      roadName: '탄천동로',
      startNodeName: '종합운동장삼거리',
      endNodeName: '청담IC',
    };
    await repository.upsertMany(
      [incident('road', road)],
      new Date('2026-12-15T13:00:00.000Z'),
    );
    await repository.upsertMany(
      [incident('road')],
      new Date('2026-12-15T13:10:00.000Z'),
    );

    const row = await prisma.roadIncident.findUnique({
      where: { accId: `${TEST_ACC_PREFIX}road` },
    });
    expect(row).toMatchObject({ linkId: '1230029600', ...road });

    const infos = await repository.findLinkInfos(['1230029600', 'unknown']);
    expect(infos.get('1230029600')).toEqual(road);
    expect(infos.has('unknown')).toBe(false);
  });

  it('기준 시각보다 오래전에 마지막으로 수집된 건만 지운다', async () => {
    await repository.upsertMany(
      [incident('old')],
      new Date('2026-11-01T00:00:00.000Z'),
    );
    await repository.upsertMany(
      [incident('recent', { expectedClearAt: null })],
      new Date('2026-12-08T00:00:00.000Z'),
    );

    await repository.deleteSeenBefore(new Date('2026-12-01T00:00:00.000Z'));

    const remaining = await prisma.roadIncident.findMany({
      where: { accId: { startsWith: TEST_ACC_PREFIX } },
      select: { accId: true, expectedClearAt: true },
    });
    expect(remaining).toEqual([
      { accId: `${TEST_ACC_PREFIX}recent`, expectedClearAt: null },
    ]);
  });
});
