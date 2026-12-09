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
        const records = placesSchema.parse(
          await readJson(join(businessesDir, file)),
        );
        for (const place of records) {
          if (distanceKm(center, place) <= radiusKm) nearby.push(place);
        }
      }
      return nearby;
    },
  };
}
