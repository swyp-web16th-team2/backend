import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  loadRecommendationCatalog,
  type RecommendationCatalog,
} from './space-recommendation.catalog.js';
import {
  type CatalogPlace,
  type Coordinates,
  type PreparedRecommendations,
  type RecommendationCandidate,
  type RecommendationInput,
  rankNearby,
  recommendationCenter,
  recommendationInputVersion,
  recommendationLimit,
  scoreMidpoints,
  withGtxASubwayLine,
} from './space-recommendation.entity.js';

const transitResponseSchema = z.object({
  status: z.literal('OK'),
  routes: z.array(
    z.object({
      properties: z.object({ totalTime: z.number().int().nonnegative() }),
    }),
  ),
});

const choicesSchema = z
  .array(
    z.object({
      id: z.string(),
      reason: z.string().trim().min(1).max(100),
    }),
  )
  .max(10);

@Injectable()
export class SpaceRecommendationService {
  private readonly logger = new Logger(SpaceRecommendationService.name);
  private catalog?: Promise<RecommendationCatalog>;
  private readonly jobs = new Map<
    string,
    {
      version: string;
      expiresAt: number;
      result: Promise<PreparedRecommendations>;
    }
  >();

  get configured(): boolean {
    return Boolean(process.env.SPACE_RECOMMENDATION_CATALOG_PATH?.trim());
  }

  prepare(
    meetingId: string,
    inputs: RecommendationInput[],
  ): Promise<PreparedRecommendations> {
    const version = recommendationInputVersion(inputs);
    const existing = this.jobs.get(meetingId);
    if (existing?.version === version && existing.expiresAt > Date.now())
      return existing.result;
    const result = this.generate(inputs, AbortSignal.timeout(5_000))
      .then((recommendations) => ({
        ...recommendations,
        inputVersion: version,
      }))
      .catch((): PreparedRecommendations => {
        this.logger.warn('장소 추천 준비 실패');
        return { inputVersion: version, candidates: [], status: 'UNAVAILABLE' };
      });
    this.jobs.delete(meetingId);
    this.jobs.set(meetingId, {
      version,
      expiresAt: Date.now() + 60_000,
      result,
    });
    if (this.jobs.size > 128) {
      const oldest = this.jobs.keys().next();
      if (!oldest.done) this.jobs.delete(oldest.value);
    }
    return result;
  }

  async loadSubwayStations(): Promise<CatalogPlace[]> {
    if (!this.configured) return [];
    try {
      return (await this.loadCatalog()).stations.map(withGtxASubwayLine);
    } catch {
      return [];
    }
  }

  private loadCatalog() {
    const path = process.env.SPACE_RECOMMENDATION_CATALOG_PATH?.trim();
    if (!path) throw new Error('Recommendation catalog is not configured');
    this.catalog ??= loadRecommendationCatalog(path).catch((error: unknown) => {
      this.catalog = undefined;
      throw error;
    });
    return this.catalog;
  }

  private async generate(
    inputs: RecommendationInput[],
    signal: AbortSignal,
  ): Promise<Omit<PreparedRecommendations, 'inputVersion'>> {
    const catalog = await this.loadCatalog();
    let shortlist = scoreMidpoints(inputs, catalog.stations, []);
    if (!shortlist.length) {
      const center = recommendationCenter(inputs);
      shortlist = scoreMidpoints(
        inputs,
        [],
        await catalog.findBusinesses(center, 20),
      );
    }
    const midpoint = await this.chooseMidpoint(inputs, shortlist, signal);
    if (!midpoint) return { candidates: [], status: 'UNAVAILABLE' };
    const { place, basis } = midpoint;
    const businesses = await catalog.findBusinesses(place, 5);
    const { ranked, commonTastes } = rankNearby(place, businesses, inputs);
    const matched = ranked
      .filter((item) => item.tasteScore > 0)
      .sort((a, b) => b.tasteScore - a.tasteScore);
    const preferred = matched.slice(0, 4);
    const pool = [
      ...preferred,
      ...ranked.filter((item) => !preferred.includes(item)),
    ].slice(0, 10);
    const choices = await this.choosePlaces(
      pool.map((item, index) => ({
        id: String(index),
        category: item.place.category,
        densityScore: item.densityScore,
        matchedTastes: item.matchedTastes,
      })),
      commonTastes,
      signal,
    );
    const aiOrder = new Map(
      choices.map((choice, index) => [choice.id, { ...choice, index }]),
    );
    const ordered = pool
      .map((item, index) => ({ ...item, choice: aiOrder.get(String(index)) }))
      .sort(
        (a, b) => (a.choice?.index ?? Infinity) - (b.choice?.index ?? Infinity),
      );
    const candidates: RecommendationCandidate[] = [
      {
        ...place,
        aiCategory: 'MIDPOINT',
        aiBasis: basis,
        aiReason:
          basis === 'TRANSIT_TIME'
            ? '가장 오래 걸리는 모임원의 예상 대중교통 시간이 짧은 만남 장소입니다.'
            : '가장 멀리 이동하는 모임원의 직선거리를 고려한 만남 장소입니다.',
      },
      ...ordered
        .filter((item) => item.tasteScore > 0)
        .map((item): RecommendationCandidate => ({
          ...item.place,
          aiCategory: 'COMMON_TASTE',
          aiBasis: basis,
          aiReason:
            item.choice?.reason ??
            `공통 취향(${item.matchedTastes.join(', ')})에 맞는 장소입니다.`,
        })),
      ...ordered.map((item): RecommendationCandidate => ({
        ...item.place,
        aiCategory: 'NEARBY',
        aiBasis: basis,
        aiReason:
          item.choice?.reason ??
          '중간 지점 주변의 상권 밀집도를 고려한 장소입니다.',
      })),
    ];
    const expected = recommendationLimit(inputs.length);
    const enough = new Set(candidates.map(({ id }) => id)).size >= expected;
    return {
      candidates,
      status:
        enough && (!process.env.GEMINI_API_KEY || choices.length)
          ? 'READY'
          : 'PARTIAL',
    };
  }

  private async chooseMidpoint(
    inputs: RecommendationInput[],
    places: CatalogPlace[],
    signal: AbortSignal,
  ) {
    const fallback = places[0] && {
      place: places[0],
      basis: 'DISTANCE' as const,
    };
    const key = process.env.KAKAO_REST_API_KEY?.trim();
    if (!key || !fallback) return fallback;
    const transitSignal = AbortSignal.any([signal, AbortSignal.timeout(2_000)]);
    const scores = await Promise.all(
      places.map(async (place) => {
        const times = await Promise.all(
          inputs.map((input) =>
            this.getTransitTime(input, place, key, transitSignal),
          ),
        );
        if (times.some((time) => time === null)) return null;
        const valid = times.filter((time) => time !== null);
        return {
          place,
          farthest: Math.max(...valid),
          total: valid.reduce((a, b) => a + b, 0),
        };
      }),
    );
    const best = scores
      .filter((score) => score !== null)
      .sort((a, b) => a.farthest - b.farthest || a.total - b.total)[0];
    return best
      ? { place: best.place, basis: 'TRANSIT_TIME' as const }
      : fallback;
  }

  private async getTransitTime(
    origin: Coordinates,
    destination: Coordinates,
    key: string,
    signal: AbortSignal,
  ): Promise<number | null> {
    if (
      origin.latitude === destination.latitude &&
      origin.longitude === destination.longitude
    ) {
      return 0;
    }
    const url = new URL('https://dapi.kakao.com/v2/routing/publictraffic');
    url.search = new URLSearchParams({
      start_x: String(origin.longitude),
      start_y: String(origin.latitude),
      end_x: String(destination.longitude),
      end_y: String(destination.latitude),
    }).toString();
    try {
      const response = await fetch(url, {
        signal,
        headers: { Authorization: `KakaoAK ${key}` },
      });
      if (!response.ok) return null;
      const data = transitResponseSchema.safeParse(await response.json());
      if (!data.success || !data.data.routes.length) return null;
      return Math.min(
        ...data.data.routes.map(({ properties }) => properties.totalTime),
      );
    } catch {
      return null;
    }
  }

  private async choosePlaces(
    candidates: {
      id: string;
      category: string;
      densityScore: number;
      matchedTastes: string[];
    }[],
    commonTastes: string[],
    signal: AbortSignal,
  ) {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || !candidates.length || signal.aborted) return [];
    const model =
      process.env.SPACE_RECOMMENDATION_GEMINI_MODEL?.trim() ||
      'gemini-3.5-flash-lite';
    const started = performance.now();
    // 실패 원인별 비율을 운영 로그로 보려고 이유와 걸린 시간만 남긴다(응답 본문·키·좌표는 남기지 않는다).
    const failed = (reason: string) => {
      this.logger.warn(
        `Gemini 추천 순서 실패: ${reason} (${Math.round(performance.now() - started)}ms)`,
      );
      return [];
    };
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]),
          headers: {
            'x-goog-api-key': key,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text:
                      '후보 ID를 추천 순서대로 배열에 담고, 제공된 업종·취향·밀집도만 근거로 짧은 한국어 이유를 작성하세요.\n' +
                      JSON.stringify({ candidates, commonTastes }),
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              responseJsonSchema: z.toJSONSchema(choicesSchema),
            },
          }),
        },
      );
      if (!response.ok) return failed(`HTTP ${response.status}`);
      const payload = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const choices = choicesSchema.parse(
        JSON.parse(payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '[]'),
      );
      const ids = new Set(candidates.map(({ id }) => id));
      if (
        new Set(choices.map(({ id }) => id)).size !== choices.length ||
        choices.some(({ id }) => !ids.has(id))
      )
        return failed('후보 ID가 맞지 않음');
      // 안전 차단(promptFeedback)이나 빈 배열 응답은 HTTP 200이어도 추천 순서를 못 받은 것이다.
      if (!choices.length) return failed('빈 추천 응답');
      this.logger.log(
        `Gemini 추천 순서 성공 (${Math.round(performance.now() - started)}ms)`,
      );
      return choices;
    } catch (error) {
      // 추천 작업 전체 제한(5초)과 Gemini 자체 제한(2초)은 둘 다 TimeoutError라 signal로 구분한다.
      return failed(
        signal.aborted
          ? '추천 작업 5초 제한'
          : error instanceof Error
            ? error.name
            : '알 수 없는 오류',
      );
    }
  }
}
