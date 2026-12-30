import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { SpaceRecommendationService } from './space-recommendation.service.js';

const station = {
  id: 'public-station:example',
  name: '테스트역',
  category: '지하철역',
  address: '테스트 주소',
  latitude: 37.5,
  longitude: 127,
};
const inputs = [
  { profileId: 'a', latitude: 37.49, longitude: 127, tastes: ['카페'] },
  { profileId: 'b', latitude: 37.51, longitude: 127, tastes: ['카페'] },
];

describe('장소 추천 공급자 연동', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'spec-004-unit-'));
    const path = join(directory, 'catalog.json');
    await writeFile(
      path,
      JSON.stringify({
        stations: [station],
        businesses: [
          {
            ...station,
            id: 'public-business:a',
            name: '카페 A',
            category: '카페',
            latitude: 37.501,
          },
          {
            ...station,
            id: 'public-business:b',
            name: '카페 B',
            category: '카페',
            latitude: 37.502,
          },
          {
            ...station,
            id: 'public-business:c',
            name: '식당 C',
            category: '한식',
            latitude: 37.503,
          },
          {
            ...station,
            id: 'public-business:distant',
            name: '먼 카페',
            category: '카페',
            latitude: 37.7,
          },
        ],
      }),
    );
    vi.stubEnv('SPACE_RECOMMENDATION_CATALOG_PATH', path);
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('KAKAO_REST_API_KEY', '');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true });
  });

  it('검증된 임시 ID의 선택을 적용하고 좌표·프로필 식별자를 전송하지 않는다', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.body).not.toContain('profileId');
      expect(init?.body).not.toContain('latitude');
      expect(init?.body).not.toContain('먼 카페');
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    { id: '1', reason: '공통 취향인 카페입니다.' },
                  ]),
                },
              ],
            },
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = new SpaceRecommendationService();
    const jobs = [
      service.prepare('meeting', inputs),
      service.prepare('meeting', inputs),
    ];
    expect(jobs[0]).toBe(jobs[1]);
    const result = await jobs[0];
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      result?.candidates.find(({ aiCategory }) => aiCategory === 'COMMON_TASTE')
        ?.aiReason,
    ).toBe('공통 취향인 카페입니다.');
    expect(result?.candidates.map(({ id }) => id)).not.toContain(
      'public-business:distant',
    );
  });

  describe('Gemini 결과 로그', () => {
    const run = () =>
      new SpaceRecommendationService().prepare('meeting', inputs);
    const geminiLogs = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.map(([message]) => String(message));

    it('HTTP 오류는 상태 코드와 걸린 시간만 남긴다', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('secret-body', { status: 429 })),
      );
      await run();
      const logs = geminiLogs(warn).filter((m) => m.startsWith('Gemini'));
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatch(/^Gemini 추천 순서 실패: HTTP 429 \(\d+ms\)$/);
      expect(logs[0]).not.toContain('secret-body');
    });

    it('네트워크 예외는 오류 이름을, 후보 ID 불일치는 그 이유를 남긴다', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('fetch failed');
        }),
      );
      await run();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({
            candidates: [
              {
                content: {
                  parts: [
                    { text: JSON.stringify([{ id: '999', reason: 'x' }]) },
                  ],
                },
              },
            ],
          }),
        ),
      );
      await new SpaceRecommendationService().prepare('meeting-2', inputs);
      const logs = geminiLogs(warn).filter((m) => m.startsWith('Gemini'));
      expect(logs[0]).toContain('TypeError');
      expect(logs[1]).toContain('후보 ID가 맞지 않음');
    });

    it('HTTP 200이어도 추천이 비어 있으면 성공이 아니라 실패로 남긴다', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      const log = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({ promptFeedback: { blockReason: 'SAFETY' } }),
        ),
      );
      await run();
      expect(geminiLogs(warn).filter((m) => m.startsWith('Gemini'))[0]).toMatch(
        /^Gemini 추천 순서 실패: 빈 추천 응답 \(\d+ms\)$/,
      );
      expect(geminiLogs(log).some((m) => m.includes('성공'))).toBe(false);
    });

    it('성공하면 경고 없이 성공 로그만 남긴다', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      const log = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({
            candidates: [
              {
                content: {
                  parts: [
                    { text: JSON.stringify([{ id: '1', reason: '좋음' }]) },
                  ],
                },
              },
            ],
          }),
        ),
      );
      await run();
      expect(geminiLogs(warn).filter((m) => m.startsWith('Gemini'))).toEqual(
        [],
      );
      expect(
        geminiLogs(log).some((m) =>
          /^Gemini 추천 순서 성공 \(\d+ms\)$/.test(m),
        ),
      ).toBe(true);
    });

    it('Gemini 호출에 별도 2초 제한을 걸지 않고 전체 5초 signal을 사용한다', async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({
            candidates: [
              {
                content: {
                  parts: [
                    { text: JSON.stringify([{ id: '1', reason: '좋음' }]) },
                  ],
                },
              },
            ],
          }),
        ),
      );
      await run();
      expect(timeoutSpy).toHaveBeenCalledWith(5_000);
      expect(timeoutSpy).not.toHaveBeenCalledWith(2_000);
    });
  });

  it('잘못된 Gemini ID는 버리고 공급자 실패 시에도 거리 기준 후보를 유지한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-kakao-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('dapi.kakao.com')
          ? new Response(null, { status: 503 })
          : Response.json({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify([
                          { id: '999', reason: '없는 후보' },
                        ]),
                      },
                    ],
                  },
                },
              ],
            }),
      ),
    );
    const result = await new SpaceRecommendationService().prepare(
      'meeting',
      inputs,
    );
    expect(result.status).toBe('PARTIAL');
    expect(result.candidates[0]).toMatchObject({
      aiCategory: 'MIDPOINT',
      aiBasis: 'DISTANCE',
    });
    expect(result.candidates.map(({ aiReason }) => aiReason)).not.toContain(
      '없는 후보',
    );
  });

  it('모든 출발지의 경로를 확보하면 대중교통 시간으로 중간 지점을 표시한다', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-kakao-key');
    const fetchMock = vi.fn(async (url: URL, options: RequestInit) => {
      expect(url.origin + url.pathname).toBe(
        'https://dapi.kakao.com/v2/routing/publictraffic',
      );
      expect(url.searchParams.get('start_x')).toBe('127');
      expect(url.searchParams.get('end_y')).toBe('37.5');
      expect(options.headers).toEqual({
        Authorization: 'KakaoAK test-kakao-key',
      });
      return Response.json({
        status: 'OK',
        routes: [
          { properties: { totalTime: 900 } },
          { properties: { totalTime: 600 } },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await new SpaceRecommendationService().prepare(
      'meeting',
      inputs,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.candidates[0]).toMatchObject({
      aiCategory: 'MIDPOINT',
      aiBasis: 'TRANSIT_TIME',
    });
  });
  it('HTTP 성공 응답이어도 출발지 하나의 경로가 없으면 거리 기준으로 돌아간다', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-kakao-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL) =>
        Response.json(
          url.searchParams.get('start_y') === '37.49'
            ? { status: 'NO_RESULTS' }
            : { status: 'OK', routes: [{ properties: { totalTime: 600 } }] },
        ),
      ),
    );
    const result = await new SpaceRecommendationService().prepare(
      'meeting',
      inputs,
    );
    expect(result.candidates[0]).toMatchObject({ aiBasis: 'DISTANCE' });
  });
});
