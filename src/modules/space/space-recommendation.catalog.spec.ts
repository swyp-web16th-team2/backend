import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRecommendationCatalog } from './space-recommendation.catalog.js';

describe('추천 카탈로그 파일', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'spec-004-catalog-'));
  });
  afterEach(async () => rm(directory, { recursive: true }));

  it('경계 양쪽의 필요한 조각만 읽고 반경 밖 장소는 제외한다', async () => {
    const place = { name: '테스트', address: '테스트 주소', category: '카페' };
    const shops = join(directory, 'businesses');
    await mkdir(shops);
    await writeFile(join(directory, 'stations.json'), '[]');
    await writeFile(
      join(shops, '749_2539.json'),
      JSON.stringify([
        { ...place, id: 'left', latitude: 37.499, longitude: 126.999 },
        { ...place, id: 'out-of-radius', latitude: 37.451, longitude: 126.951 },
      ]),
    );
    await writeFile(
      join(shops, '750_2540.json'),
      JSON.stringify([
        { ...place, id: 'right', latitude: 37.501, longitude: 127.001 },
      ]),
    );
    await writeFile(join(shops, '800_2600.json'), 'must not be read');
    const catalog = await loadRecommendationCatalog(directory);
    const places = await catalog.findBusinesses(
      { latitude: 37.5, longitude: 127 },
      5,
    );
    expect(places.map(({ id }) => id).sort()).toEqual(['left', 'right']);
  });

  it('큰 단일 JSON은 파싱 전에 거부한다', async () => {
    const path = join(directory, 'legacy.json');
    await writeFile(path, '{}');
    await truncate(path, 16 * 1024 * 1024 + 1);
    await expect(loadRecommendationCatalog(path)).rejects.toThrow('size limit');
  });
});
