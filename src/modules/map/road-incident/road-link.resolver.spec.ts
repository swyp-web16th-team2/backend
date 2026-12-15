import { describe, expect, it, vi } from 'vitest';
import type { RoadIncident, RoadLinkInfo } from './road-incident.entity.js';
import type { RoadIncidentRepository } from './road-incident.repository.js';
import { RoadLinkResolver } from './road-link.resolver.js';
import type { TopisLinkInfoClient } from './topis-link-info.client.js';

function incident(accId: string, linkId: string | null): RoadIncident {
  return {
    accId,
    accType: 'A04',
    accDtype: '04B01',
    type: 'CONSTRUCTION',
    description: '공사',
    linkId,
    lat: 37.5,
    lng: 127,
    startedAt: new Date('2026-12-15T00:00:00.000Z'),
    expectedClearAt: null,
  };
}

const TANCHEON: RoadLinkInfo = {
  roadName: '탄천동로',
  startNodeName: '종합운동장삼거리',
  endNodeName: '청담IC',
};

function createResolver(stored = new Map<string, RoadLinkInfo>()) {
  const fetchLinkInfo = vi.fn().mockResolvedValue(TANCHEON);
  const findLinkInfos = vi.fn().mockResolvedValue(stored);
  const resolver = new RoadLinkResolver(
    { fetchLinkInfo } as unknown as TopisLinkInfoClient,
    { findLinkInfos } as unknown as RoadIncidentRepository,
  );
  return { resolver, fetchLinkInfo, findLinkInfos };
}

describe('RoadLinkResolver', () => {
  it('link_id마다 한 번만 조회해서 도로명을 붙이고, link_id가 없는 건은 그대로 둔다', async () => {
    const { resolver, fetchLinkInfo } = createResolver();

    const result = await resolver.attach([
      incident('a', '1230029600'),
      incident('b', '1230029600'),
      incident('c', null),
    ]);

    expect(fetchLinkInfo).toHaveBeenCalledTimes(1);
    expect(result[0]).toMatchObject(TANCHEON);
    expect(result[1]).toMatchObject(TANCHEON);
    expect(result[2].roadName).toBeUndefined();
  });

  it('다음 수집 때는 캐시를 써서 다시 조회하지 않는다', async () => {
    const { resolver, fetchLinkInfo } = createResolver();

    await resolver.attach([incident('a', '1230029600')]);
    await resolver.attach([incident('a', '1230029600')]);

    expect(fetchLinkInfo).toHaveBeenCalledTimes(1);
  });

  it('DB에 이미 저장된 도로명이 있으면 LinkInfo를 부르지 않는다', async () => {
    const { resolver, fetchLinkInfo } = createResolver(
      new Map([['1230029600', TANCHEON]]),
    );

    const [result] = await resolver.attach([incident('a', '1230029600')]);

    expect(fetchLinkInfo).not.toHaveBeenCalled();
    expect(result).toMatchObject(TANCHEON);
  });

  it('조회에 실패한 건은 도로명 없이 두고 다음 수집 때 다시 시도한다', async () => {
    const { resolver, fetchLinkInfo } = createResolver();
    fetchLinkInfo.mockRejectedValueOnce(new Error('timeout'));

    const [first] = await resolver.attach([incident('a', '1230029600')]);
    const [second] = await resolver.attach([incident('a', '1230029600')]);

    expect(first.roadName).toBeUndefined();
    expect(second).toMatchObject(TANCHEON);
    expect(fetchLinkInfo).toHaveBeenCalledTimes(2);
  });

  it('연속 3번 실패하면 이번 주기의 나머지 조회는 건너뛴다', async () => {
    const { resolver, fetchLinkInfo } = createResolver();
    fetchLinkInfo.mockRejectedValue(new Error('down'));

    await resolver.attach(
      ['1', '2', '3', '4', '5'].map((id) => incident(id, id)),
    );

    expect(fetchLinkInfo).toHaveBeenCalledTimes(3);
  });
});
