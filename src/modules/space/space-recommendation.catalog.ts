import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  catalogPlaceSchema,
  type CatalogPlace,
  type Coordinates,
  distanceKm,
} from './space-recommendation.entity.js';

const MAX_CATALOG_FILE_BYTES = 16 * 1024 * 1024;
const CELLS_PER_DEGREE = 20;
// ponytail: 조각 개수로만 제한한다. 반경 5km는 조각 6~9개라 두 지역을 번갈아 써도 다시 읽지 않는다.
// 메모리가 빠듯해지면 바이트 기준으로 바꾼다.
const MAX_CACHED_SHARDS = 12;
const placesSchema = z.array(catalogPlaceSchema);
const legacyCatalogSchema = z.object({
  stations: placesSchema,
  businesses: placesSchema,
});

export interface RecommendationCatalog {
  stations: CatalogPlace[];
  findBusinesses(
    center: Coordinates,
    radiusKm: number,
  ): Promise<CatalogPlace[]>;
}

async function readJson(path: string): Promise<unknown> {
  if ((await stat(path)).size > MAX_CATALOG_FILE_BYTES) {
    throw new Error('Recommendation catalog file exceeds the size limit');
  }
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

function parseShardPlaces(contents: unknown): CatalogPlace[] {
  const parseWithSchema = () => placesSchema.parse(contents);
  if (!Array.isArray(contents)) return parseWithSchema();

  const places: CatalogPlace[] = [];
  // 기존 스키마와 같은 필드를 빠르게 검증한다.
  // 예외 데이터는 기존 스키마로 다시 읽어 오류와 기본값 처리 방식을 유지한다.
  for (const entry of contents as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return parseWithSchema();
    }
    const { id, name, address, category, subwayLine, latitude, longitude } =
      entry as Partial<Record<keyof CatalogPlace, unknown>>;
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof name !== 'string' ||
      name.length === 0 ||
      typeof address !== 'string' ||
      address.length === 0 ||
      typeof category !== 'string' ||
      category.length === 0 ||
      (subwayLine != null && typeof subwayLine !== 'string') ||
      typeof latitude !== 'number' ||
      !(latitude >= -90 && latitude <= 90) ||
      typeof longitude !== 'number' ||
      !(longitude >= -180 && longitude <= 180)
    )
      return parseWithSchema();

    places.push({
      id,
      name,
      address,
      category,
      subwayLine: subwayLine ?? null,
      latitude,
      longitude,
    });
  }
  return places;
}

export async function loadRecommendationCatalog(
  path: string,
): Promise<RecommendationCatalog> {
  if (!(await stat(path)).isDirectory()) {
    const { stations, businesses } = legacyCatalogSchema.parse(
      await readJson(path),
    );
    return {
      stations,
      findBusinesses: async (center, radiusKm) =>
        businesses.filter((place) => distanceKm(center, place) <= radiusKm),
    };
  }

  const businessesDir = join(path, 'businesses');
  const stations = placesSchema.parse(
    await readJson(join(path, 'stations.json')),
  );
  // 요청마다 같은 조각을 다시 파싱하지 않도록 파일 수정 시각·크기가 같으면 재사용한다.
  const shards = new Map<
    string,
    { version: string; places: Promise<CatalogPlace[]> }
  >();
  const loadShard = async (file: string) => {
    const path = join(businessesDir, file);
    const { mtimeMs, size } = await stat(path);
    const version = `${mtimeMs}:${size}`;
    let shard = shards.get(file);
    if (shard?.version !== version) {
      shard = {
        version,
        places: readJson(path).then(parseShardPlaces),
      };
      shard.places.catch(() => {
        if (shards.get(file) === shard) shards.delete(file);
      });
    }
    shards.delete(file);
    shards.set(file, shard);
    if (shards.size > MAX_CACHED_SHARDS) {
      shards.delete(shards.keys().next().value!);
    }
    return shard.places;
  };
  const files = (await readdir(businessesDir)).flatMap((file) => {
    const match = /^(-?\d+)_(-?\d+)\.json$/.exec(file);
    return match
      ? [{ file, latCell: Number(match[1]), lngCell: Number(match[2]) }]
      : [];
  });
  return {
    stations,
    async findBusinesses(center, radiusKm) {
      const latDelta = radiusKm / 110;
      const maxAbsoluteLatitude = Math.min(
        90,
        Math.abs(center.latitude) + latDelta,
      );
      const lngDelta =
        radiusKm / (110 * Math.cos((maxAbsoluteLatitude * Math.PI) / 180));
      const latMin = Math.floor(
        (center.latitude - latDelta) * CELLS_PER_DEGREE,
      );
      const latMax = Math.floor(
        (center.latitude + latDelta) * CELLS_PER_DEGREE,
      );
      const lngMin = Math.floor(
        (center.longitude - lngDelta) * CELLS_PER_DEGREE,
      );
      const lngMax = Math.floor(
        (center.longitude + lngDelta) * CELLS_PER_DEGREE,
      );
      const nearby: CatalogPlace[] = [];
      for (const { file, latCell, lngCell } of files) {
        if (
          latCell < latMin ||
          latCell > latMax ||
          lngCell < lngMin ||
          lngCell > lngMax
        )
          continue;
        for (const place of await loadShard(file)) {
          if (distanceKm(center, place) <= radiusKm) nearby.push(place);
        }
      }
      return nearby;
    },
  };
}
