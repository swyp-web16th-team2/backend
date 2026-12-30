import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard.js';
import { PrismaService } from '../src/db/prisma.service.js';
import { KakaoLocalClient } from '../src/modules/place/kakao-local.client.js';
import { SpaceCollectingGateway } from '../src/modules/space/space-collecting.gateway.js';
import { SpaceRecommendationService } from '../src/modules/space/space-recommendation.service.js';
import {
  recommendationInputVersion,
  type PreparedRecommendations,
} from '../src/modules/space/space-recommendation.entity.js';
import { AUTO_VOTING_DELAY_MS } from '../src/modules/space/space-share.entity.js';
import { SpaceVotingRepository } from '../src/modules/space/space-voting.repository.js';
import { SpaceVotingService } from '../src/modules/space/space-voting.service.js';
import { setupApp } from '../src/setup-app.js';

const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(
    process.env.DATABASE_URL ?? '',
  );
const location = {
  name: '강남역',
  address: '서울 강남구 강남대로 396',
  latitude: 37.4979,
  longitude: 127.0276,
};
const proposedPlace = { ...location, name: '강남 카페' };

describe.skipIf(!isLocalDb)('장소 후보 조회와 투표 시작 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let votingService: SpaceVotingService;
  let votingRepository: SpaceVotingRepository;
  let gateway: SpaceCollectingGateway;
  let recommendations: SpaceRecommendationService;
  let kakaoLocal: KakaoLocalClient;
  let catalogPath: string;
  let catalogDirectory: string;
  const spaceIds: string[] = [];

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = module.get(PrismaService);
    votingService = module.get(SpaceVotingService);
    votingRepository = module.get(SpaceVotingRepository);
    gateway = module.get(SpaceCollectingGateway);
    recommendations = module.get(SpaceRecommendationService);
    kakaoLocal = module.get(KakaoLocalClient);
    catalogDirectory = await mkdtemp(joinPath(tmpdir(), 'spec-004-'));
    catalogPath = joinPath(catalogDirectory, 'catalog.json');
    await writeFile(
      catalogPath,
      JSON.stringify({
        stations: [
          {
            ...location,
            id: 'public-station:test',
            category: '지하철역',
            subwayLine: '2호선',
          },
        ],
        businesses: [
          { ...proposedPlace, id: 'public-business:cafe', category: '카페' },
          {
            ...location,
            id: 'public-business:restaurant',
            name: '테스트 식당',
            category: '한식',
          },
          {
            ...location,
            id: 'public-business:culture',
            name: '테스트 문화시설',
            category: '전시',
          },
          {
            ...location,
            id: 'public-business:far',
            name: '먼 테스트 식당',
            category: '한식',
            latitude: 38,
          },
        ],
      }),
    );
  });

  beforeEach(() => {
    vi.stubEnv('KAKAO_REST_API_KEY', '');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await prisma.space.deleteMany({
      where: { id: { in: spaceIds.splice(0) } },
    });
  });
  afterAll(async () => {
    await app?.close();
    if (catalogDirectory) await rm(catalogDirectory, { recursive: true });
  });

  function enableRecommendations() {
    vi.stubEnv('SPACE_RECOMMENDATION_CATALOG_PATH', catalogPath);
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('KAKAO_REST_API_KEY', '');
  }

  function cookie(headers: Record<string, unknown>): string {
    const cookies = headers['set-cookie'] as string[];
    const session = cookies.find((value) => value.startsWith('moit_session='));
    expect(session).toBeDefined();
    return session!.split(';')[0]!;
  }

  async function createSpace(expectedMembers = 4) {
    const response = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '투표 테스트',
        scheduledAt: '2099-12-20T18:00:00+09:00',
        expectedMembers,
        host: { nickname: '모임장', pin: '1234' },
      })
      .expect(201);
    const body = response.body as {
      spaceId: string;
      meeting: { id: string };
      profile: { id: string };
    };
    spaceIds.push(body.spaceId);
    const root = `/api/spaces/${body.spaceId}`;
    return {
      ...body,
      cookie: cookie(response.headers),
      root,
      meetingId: body.meeting.id,
      startPath: `${root}/meetings/${body.meeting.id}/voting/start`,
    };
  }

  async function join(root: string, nickname = '참가자') {
    const response = await request(app.getHttpServer())
      .post(`${root}/profiles`)
      .send({ nickname, pin: '5678' })
      .expect(201);
    return {
      id: (response.body as { profile: { id: string } }).profile.id,
      cookie: cookie(response.headers),
    };
  }

  function save(
    root: string,
    session: string,
    proposal: typeof proposedPlace | null = null,
  ) {
    return request(app.getHttpServer())
      .put(`${root}/my-input`)
      .set('Cookie', session)
      .send({
        startingPoint: location,
        tastes: ['맛집', '카페', '야경'],
        proposedPlace: proposal,
      });
  }

  function start(path: string, session: string) {
    return request(app.getHttpServer()).post(path).set('Cookie', session);
  }

  function list(root: string, session: string) {
    return request(app.getHttpServer())
      .get(`${root}/candidates`)
      .set('Cookie', session);
  }

  function readMeeting(id: string) {
    return prisma.meeting.findUniqueOrThrow({ where: { id } });
  }

  async function setSharedAt(id: string, offsetFromDeadline: number) {
    await prisma.meeting.update({
      where: { id },
      data: {
        sharedAt: new Date(
          Date.now() - AUTO_VOTING_DELAY_MS - offsetFromDeadline,
        ),
      },
    });
  }

  it('같은 후보를 제안한 모임원만 집계하고, 변경 시 이전 제안자를 제외한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie, proposedPlace).expect(200);
    expect(
      (await list(host.root, member.cookie).expect(200)).body,
    ).toMatchObject({
      candidates: [
        {
          sourceType: 'USER',
          proposerNicknames: ['모임장', '참가자'],
          proposerCount: 2,
        },
      ],
    });

    await save(host.root, host.cookie).expect(200);
    expect(
      (await list(host.root, member.cookie).expect(200)).body,
    ).toMatchObject({
      candidates: [
        { sourceType: 'USER', proposerNicknames: ['참가자'], proposerCount: 1 },
      ],
    });
    await start(host.startPath, host.cookie).expect(200);
    const late = await join(host.root, '늦은 참가자');
    expect((await list(host.root, late.cookie).expect(200)).body).toMatchObject(
      {
        candidates: [
          {
            sourceType: 'USER',
            proposerNicknames: ['참가자'],
            proposerCount: 1,
          },
        ],
      },
    );
  });

  it('후보 조회는 같은 공간의 세션만 허용하고 수동 시작은 최신 회차의 모임장만 허용한다', async () => {
    const host = await createSpace();
    const outsider = await createSpace();
    const member = await join(host.root);

    await request(app.getHttpServer())
      .get(`${host.root}/candidates`)
      .expect(401);
    await request(app.getHttpServer()).post(host.startPath).expect(401);
    await list(host.root, outsider.cookie).expect(403);
    await start(host.startPath, outsider.cookie).expect(403);
    const forbidden = await start(host.startPath, member.cookie).expect(403);
    expect(forbidden.body).toMatchObject({ code: 'HOST_ONLY_ACTION' });

    const invalid = await start(
      `${host.root}/meetings/invalid/voting/start`,
      host.cookie,
    ).expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    await start(
      `${host.root}/meetings/${outsider.meetingId}/voting/start`,
      host.cookie,
    ).expect(404);

    await save(host.root, host.cookie, proposedPlace).expect(200);
    await prisma.meetingParticipantInput.create({
      data: {
        meetingId: host.meetingId,
        spaceId: host.spaceId,
        profileId: member.id,
        startingPointCompletedAt: new Date(),
        tasteCompletedAt: new Date(),
      },
    });
    const insufficient = await start(host.startPath, host.cookie).expect(409);
    expect(insufficient.body).toMatchObject({
      code: 'VOTING_NOT_ENOUGH_COMPLETED_INPUTS',
    });
    const response = await list(host.root, member.cookie).expect(200);
    expect(response.body).toMatchObject({
      meetingId: host.meetingId,
      meetingStatus: 'COLLECTING',
      votingSelectionLimit: null,
      candidates: [{ sourceType: 'USER', name: proposedPlace.name }],
    });
  });

  it('역을 포함해 구·법정동을 반환하고 미확인 후보는 null을 반환한다', async () => {
    const lookup = vi
      .spyOn(kakaoLocal, 'findLegalDong')
      .mockImplementation(async (latitude) =>
        latitude === 37.5477 ? '마포구 상수동' : null,
      );
    const host = await createSpace(4);
    const member = await join(host.root);
    const another = await join(host.root, '추가 참가자');
    const station = {
      ...proposedPlace,
      name: '상수역 6호선',
      address: '서울 마포구 독막로 지하85',
      latitude: 37.5477,
      longitude: 126.9228,
      category: '지하철역',
    };
    const withLocality = { ...proposedPlace, address: '서울 서초구 잠원동 65' };
    await save(host.root, host.cookie, withLocality).expect(200);
    await save(host.root, member.cookie, proposedPlace).expect(200);
    await save(host.root, another.cookie, station).expect(200);
    const response = await list(host.root, host.cookie).expect(200);
    expect(response.body.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          address: withLocality.address,
          displayAddress: '서초구 잠원동',
        }),
        expect.objectContaining({
          address: proposedPlace.address,
          displayAddress: null,
        }),
        expect.objectContaining({
          name: station.name,
          address: station.address,
          displayAddress: '마포구 상수동',
          categoryGroup: 'STATION',
        }),
      ]),
    );
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenCalledWith(station.latitude, station.longitude);
    expect(lookup).toHaveBeenCalledWith(
      proposedPlace.latitude,
      proposedPlace.longitude,
    );
  });

  it('기존 지하철 값을 유지하고 카탈로그에서 인근 노선을 보완한다', async () => {
    const host = await createSpace();
    const proposal = { ...proposedPlace, subwayLine: '강남역' };
    await save(host.root, host.cookie, proposal).expect(200);

    const before = await list(host.root, host.cookie).expect(200);
    expect(before.body.candidates[0]).toMatchObject({
      subwayLine: '강남역',
      subwayLines: [],
    });

    enableRecommendations();
    const after = await list(host.root, host.cookie).expect(200);
    expect(after.body.candidates[0]).toMatchObject({
      subwayLine: '강남역',
      subwayLines: ['2호선'],
    });
  });

  it('후보 좌표 1.5km 안에 노선이 없으면 최인접 역의 노선 하나를 반환한다', async () => {
    enableRecommendations();
    const host = await createSpace();
    await save(host.root, host.cookie, {
      ...proposedPlace,
      latitude: 37.53,
    }).expect(200);
    const response = await list(host.root, host.cookie).expect(200);
    expect(response.body.candidates[0]).toMatchObject({
      subwayLine: null,
      subwayLines: ['2호선'],
    });
  });

  it('공유 전에도 설정 인원 전원이 완료하면 입력 저장과 동시에 시작한다', async () => {
    const host = await createSpace(2);
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    expect(await readMeeting(host.meetingId)).toMatchObject({
      status: 'COLLECTING',
      sharedAt: null,
    });

    const lastInput = await save(host.root, member.cookie).expect(200);
    expect(lastInput.body).toMatchObject({ meetingStatus: 'VOTING' });
    const meeting = await readMeeting(host.meetingId);
    expect(meeting.votingParticipantProfileIds).toEqual(
      [host.profile.id, member.id].sort(),
    );
    expect(meeting.votingCandidateIds).toHaveLength(1);
  });

  it('48시간 전에는 대기하고 기한이 지난 완료자 2명 회차는 요청 없이 서버 작업으로 시작한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await setSharedAt(host.meetingId, -60_000);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    await votingService.startEligibleMeetings();
    expect((await readMeeting(host.meetingId)).status).toBe('COLLECTING');

    await setSharedAt(host.meetingId, 1_000);
    await votingService.startEligibleMeetings();
    expect((await readMeeting(host.meetingId)).status).toBe('VOTING');
  });

  it('48시간에 1명만 완료했다면 입력을 대기하고 두 번째 완료 요청에서 시작한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await setSharedAt(host.meetingId, 1_000);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await votingService.startEligibleMeetings();
    expect((await readMeeting(host.meetingId)).status).toBe('COLLECTING');

    const secondInput = await save(host.root, member.cookie).expect(200);
    expect(secondInput.body).toMatchObject({ meetingStatus: 'VOTING' });
  });

  it('전원 완료 또는 기한 경과 후에도 빈 후보 목록이면 입력을 열어 두고 직접 제안 후 시작한다', async () => {
    const host = await createSpace(2);
    const member = await join(host.root);
    await setSharedAt(host.meetingId, 1_000);
    await save(host.root, host.cookie).expect(200);
    await save(host.root, member.cookie).expect(200);
    await votingService.startEligibleMeetings();
    const blocked = await start(host.startPath, host.cookie).expect(409);
    expect(blocked.body).toMatchObject({ code: 'VOTING_NO_CANDIDATES' });
    const empty = await list(host.root, member.cookie).expect(200);
    expect(empty.body).toMatchObject({
      meetingStatus: 'COLLECTING',
      candidates: [],
    });

    const resubmit = await save(host.root, host.cookie, proposedPlace).expect(
      200,
    );
    expect(resubmit.body).toMatchObject({ meetingStatus: 'VOTING' });
  });

  it('수동 시작·자동 작업·중복 요청이 겹쳐도 한 번만 고정하고 새 참가자에게 같은 후보를 제공한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await join(host.root, '미완료');
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    const aiCandidate = await prisma.placeCandidate.create({
      data: {
        meetingId: host.meetingId,
        sourceType: 'AI',
        aiCategory: 'MIDPOINT',
        ...location,
      },
    });
    const before = await list(host.root, member.cookie).expect(200);
    expect(before.body).toMatchObject({
      candidates: [
        { sourceType: 'USER', aiCategory: null },
        { id: aiCandidate.id, sourceType: 'AI', aiCategory: 'MIDPOINT' },
      ],
    });

    await setSharedAt(host.meetingId, 1_000);
    const published = vi.spyOn(gateway, 'publishUpdated');
    const [first, second] = await Promise.all([
      start(host.startPath, host.cookie).expect(200),
      start(host.startPath, host.cookie).expect(200),
      votingService.startEligibleMeetings(),
      votingService.startEligibleMeetings(),
    ]);
    expect(first.body).toEqual(second.body);
    expect(first.body).toMatchObject({
      meetingStatus: 'VOTING',
      votingStartedAt: expect.any(String),
    });
    expect(
      published.mock.calls.filter(
        ([, trigger]) => trigger === 'voting_started',
      ),
    ).toHaveLength(1);
    const snapshot = await readMeeting(host.meetingId);
    expect(snapshot.votingStartedAt?.toISOString()).toBe(
      (first.body as { votingStartedAt: string }).votingStartedAt,
    );
    expect(snapshot.votingCandidateIds).toHaveLength(2);
    expect(snapshot.votingSelectionLimit).toBe(1);
    expect(snapshot.votingParticipantProfileIds).toEqual(
      [host.profile.id, member.id].sort(),
    );

    const late = await join(host.root, '늦은 참가자');
    await prisma.placeCandidate.create({
      data: { meetingId: host.meetingId, sourceType: 'AI', ...location },
    });
    const lateList = await list(host.root, late.cookie).expect(200);
    expect(lateList.body).toMatchObject({
      meetingStatus: 'VOTING',
      votingSelectionLimit: 1,
      candidates: (before.body as { candidates: object[] }).candidates.map(
        (candidate) => ({ ...candidate, voteCount: 0 }),
      ),
    });
    await save(host.root, late.cookie, proposedPlace).expect(409);
    const repeat = await start(host.startPath, host.cookie).expect(200);
    expect(repeat.body).toEqual(first.body);
    expect(await readMeeting(host.meetingId)).toEqual(snapshot);
  });

  it('마지막 입력과 수동 시작이 겹치면 응답과 고정 목록에 같은 선후관계가 반영된다', async () => {
    const host = await createSpace(3);
    const firstMember = await join(host.root);
    const lastMember = await join(host.root, '마지막 참가자');
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, firstMember.cookie).expect(200);

    const [input, voting] = await Promise.all([
      save(host.root, lastMember.cookie, {
        ...proposedPlace,
        name: '다른 후보',
      }),
      start(host.startPath, host.cookie).expect(200),
    ]);
    const meeting = await readMeeting(host.meetingId);
    expect(meeting.status).toBe('VOTING');
    expect(voting.body).toMatchObject({
      votingStartedAt: meeting.votingStartedAt?.toISOString(),
    });
    if (input.status === 200) {
      expect(input.body).toMatchObject({ meetingStatus: 'VOTING' });
      expect(meeting.votingParticipantProfileIds).toContain(lastMember.id);
      expect(meeting.votingCandidateIds).toHaveLength(2);
    } else {
      expect(input.status).toBe(409);
      expect(input.body).toMatchObject({ code: 'MEETING_INPUT_CLOSED' });
      expect(meeting.votingParticipantProfileIds).not.toContain(lastMember.id);
      expect(meeting.votingCandidateIds).toHaveLength(1);
    }
  });

  it('48시간 이내라도 모임장이 2명 완료 후 수동으로 시작할 수 있다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    const response = await start(host.startPath, host.cookie).expect(200);
    expect(response.body).toMatchObject({ meetingStatus: 'VOTING' });
    expect(await readMeeting(host.meetingId)).toMatchObject({
      status: 'VOTING',
      sharedAt: null,
    });
  });
  it('추천 후보 저장 트랜잭션이 5초를 넘어도 자동 시작하고 늦은 참가자에게 같은 후보를 제공한다', async () => {
    enableRecommendations();
    const host = await createSpace(2);
    const member = await join(host.root);
    await save(host.root, host.cookie).expect(200);
    const tryStart = votingRepository.tryStart.bind(votingRepository);
    const slowStart = vi
      .spyOn(votingRepository, 'tryStart')
      .mockImplementationOnce(async (...args) => {
        await delay(5_200);
        return tryStart(...args);
      });
    const saved = await save(host.root, member.cookie)
      .expect(200)
      .then((response) => response)
      .finally(() => slowStart.mockRestore());
    expect(saved.body).toMatchObject({ meetingStatus: 'VOTING' });
    const listForHost = await list(host.root, host.cookie).expect(200);
    expect(listForHost.body).toMatchObject({
      recommendationStatus: 'READY',
      candidates: expect.arrayContaining([
        expect.objectContaining({
          sourceType: 'AI',
          proposerNicknames: [],
          proposerCount: 0,
          aiCategory: 'MIDPOINT',
          aiBasis: 'DISTANCE',
        }),
        expect.objectContaining({
          sourceType: 'AI',
          aiCategory: 'COMMON_TASTE',
          aiReason: expect.any(String),
        }),
        expect.objectContaining({ sourceType: 'AI', aiCategory: 'NEARBY' }),
      ]),
    });
    const late = await join(host.root, '늦은 참가자');
    expect((await list(host.root, late.cookie).expect(200)).body).toEqual(
      listForHost.body,
    );
  }, 15_000);

  it('추천 준비가 5초를 넘어도 마지막 입력 요청에서 자동으로 투표를 시작한다', async () => {
    enableRecommendations();
    const host = await createSpace(2);
    const member = await join(host.root);
    await save(host.root, host.cookie).expect(200);

    const prepare = recommendations.prepare.bind(recommendations);
    const slowPreparation = vi
      .spyOn(recommendations, 'prepare')
      .mockImplementationOnce(async (...args) => {
        await delay(5_200);
        return prepare(...args);
      });
    try {
      const saved = await save(host.root, member.cookie).expect(200);
      expect(saved.body.meetingStatus).toBe('VOTING');
      const result = await list(host.root, host.cookie).expect(200);
      expect(result.body.candidates).toHaveLength(3);
    } finally {
      slowPreparation.mockRestore();
    }
  }, 15_000);

  it('48시간 자동 작업과 수동 시작이 겹쳐도 추천 후보를 한 번만 저장한다', async () => {
    enableRecommendations();
    const host = await createSpace();
    const member = await join(host.root);
    await save(host.root, host.cookie).expect(200);
    await save(host.root, member.cookie).expect(200);
    expect((await readMeeting(host.meetingId)).status).toBe('COLLECTING');
    await setSharedAt(host.meetingId, 1_000);

    const published = vi.spyOn(gateway, 'publishUpdated');
    await Promise.all([
      votingService.startEligibleMeetings(),
      start(host.startPath, host.cookie).expect(200),
    ]);
    const meeting = await readMeeting(host.meetingId);
    const candidates = await prisma.placeCandidate.findMany({
      where: { meetingId: host.meetingId },
    });
    expect(meeting.status).toBe('VOTING');
    expect(candidates).toHaveLength(3);
    expect(meeting.votingCandidateIds).toEqual(
      expect.arrayContaining(candidates.map(({ id }) => id)),
    );
    expect(
      published.mock.calls.filter(
        ([, trigger]) => trigger === 'voting_started',
      ),
    ).toHaveLength(1);
  });

  it('직접 제안과 겹친 추천은 직접 제안으로 유지하고 다른 후보로 채운다', async () => {
    enableRecommendations();
    const host = await createSpace(2);
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    const result = await list(host.root, member.cookie).expect(200);
    const { candidates } = result.body as {
      candidates: { name: string; sourceType: string }[];
    };
    expect(
      candidates.filter((item) => item.name === proposedPlace.name),
    ).toEqual([expect.objectContaining({ sourceType: 'USER' })]);
    expect(candidates.filter((item) => item.sourceType === 'AI')).toHaveLength(
      3,
    );
  });

  it('추천 준비 중 입력 변경은 이전 입력의 후보를 고정하지 않는다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    enableRecommendations();
    let resolvePreparation!: (result: PreparedRecommendations) => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const prepare = vi
      .spyOn(recommendations, 'prepare')
      .mockImplementationOnce((_, inputs) => {
        return new Promise<PreparedRecommendations>((resolve) => {
          resolvePreparation = (result) =>
            resolve({
              ...result,
              inputVersion: recommendationInputVersion(inputs),
            });
          notifyStarted();
        });
      });
    const starting = start(host.startPath, host.cookie).then(
      (response) => response,
    );
    await started;
    await request(app.getHttpServer())
      .put(`${host.root}/my-input`)
      .set('Cookie', member.cookie)
      .send({
        startingPoint: { ...location, latitude: 37.51 },
        tastes: ['맛집', '카페', '야경'],
      })
      .expect(200);
    resolvePreparation({
      inputVersion: '',
      candidates: [],
      status: 'UNAVAILABLE',
    });
    const response = await starting;
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: 'VOTING_INPUT_CHANGED' });
    expect((await readMeeting(host.meetingId)).status).toBe('COLLECTING');
    expect(prepare).toHaveBeenCalledTimes(2);
    await start(host.startPath, host.cookie).expect(200);
  });
  it('늦은 합류자의 투표와 최신 선택을 집계하고 공동 1위 중 한 곳만 확정한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    const otherSpace = await createSpace();
    const places = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        prisma.placeCandidate.create({
          data: {
            ...location,
            address: `테스트 주소 ${index}`,
            name: `후보 ${index}`,
            sourceType: 'USER',
            meetingId: host.meetingId,
          },
        }),
      ),
    );
    await save(host.root, host.cookie).expect(200);
    await save(host.root, member.cookie).expect(200);
    const started = await start(host.startPath, host.cookie).expect(200);
    expect(
      Date.parse(started.body.votingEndsAt) -
        Date.parse(started.body.votingStartedAt),
    ).toBe(48 * 60 * 60 * 1000);
    const late = await join(host.root, '늦은 합류');
    const root = host.startPath.replace(/\/start$/, '');
    const ballot = (session: string, candidateIds: string[]) =>
      request(app.getHttpServer())
        .put(`${root}/ballot`)
        .set('Cookie', session)
        .send({ candidateIds });
    const close = (session: string) =>
      request(app.getHttpServer()).post(`${root}/close`).set('Cookie', session);
    const confirm = (session: string, candidateId: string) =>
      request(app.getHttpServer())
        .post(`${root}/confirm`)
        .set('Cookie', session)
        .send({ candidateId });

    const [first, second, third] = places.map(({ id }) => id) as [
      string,
      string,
      string,
    ];
    const foreign = await prisma.placeCandidate.create({
      data: {
        ...location,
        sourceType: 'USER',
        meetingId: otherSpace.meetingId,
      },
    });
    const liveCandidates = async (cookie: string) =>
      (await list(host.root, cookie).expect(200)).body.candidates;
    await list(host.root, otherSpace.cookie).expect(403);
    expect(await liveCandidates(host.cookie)).toEqual(
      places.map(() =>
        expect.objectContaining({ voteCount: 0, isLeading: false }),
      ),
    );
    const publish = vi.spyOn(gateway, 'publishUpdated');
    await ballot(otherSpace.cookie, [first]).expect(403);
    await ballot(host.cookie, [first, first]).expect(400);
    await ballot(host.cookie, [first, second, third]).expect(400);
    await ballot(host.cookie, [foreign.id]).expect(400);
    await ballot(host.cookie, [first]).expect(200);
    expect(await liveCandidates(member.cookie)).toEqual(
      expect.arrayContaining(
        places.map(({ id }) =>
          expect.objectContaining({
            id,
            voteCount: id === first ? 1 : 0,
            isLeading: id === first,
          }),
        ),
      ),
    );
    await ballot(host.cookie, [first, third]).expect(200);
    expect(publish).toHaveBeenCalledWith(host.spaceId, 'ballot_updated');
    expect(await liveCandidates(member.cookie)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first, voteCount: 1, isLeading: true }),
        expect.objectContaining({ id: third, voteCount: 1, isLeading: true }),
        expect.objectContaining({ id: second, voteCount: 0, isLeading: false }),
      ]),
    );

    await close(host.cookie).expect(409);
    await ballot(host.cookie, [first, second]).expect(200);
    await ballot(late.cookie, [second, first]).expect(200);
    const live = await liveCandidates(host.cookie);
    expect(live).toEqual(await liveCandidates(late.cookie));
    expect(live).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first, voteCount: 2, isLeading: true }),
        expect.objectContaining({ id: second, voteCount: 2, isLeading: true }),
        expect.objectContaining({ id: third, voteCount: 0, isLeading: false }),
      ]),
    );

    await close(late.cookie).expect(403);
    expect((await list(host.root, host.cookie).expect(200)).body).toMatchObject(
      {
        meetingStatus: 'VOTING',
        myCandidateIds: [first, second],
        submittedBallotCount: 2,
        canCloseVoting: true,
        result: null,
      },
    );

    const [closed, repeated, racingBallot] = await Promise.all([
      close(host.cookie).expect(200),
      close(host.cookie).expect(200),
      ballot(member.cookie, [first, second]),
    ]);
    expect([200, 409]).toContain(racingBallot.status);
    const winningVotes = racingBallot.status === 200 ? 3 : 2;
    expect(closed.body).toEqual(repeated.body);
    expect(closed.body.meetingStatus).toBe('VOTE_CLOSED');
    expect(publish).toHaveBeenCalledWith(host.spaceId, 'voting_closed');
    expect(await liveCandidates(late.cookie)).toEqual(
      expect.arrayContaining(
        places.map(({ id }) =>
          expect.objectContaining({
            id,
            voteCount: id === first || id === second ? winningVotes : 0,
            isLeading: false,
          }),
        ),
      ),
    );

    expect(closed.body.result.winningCandidateIds).toEqual(
      expect.arrayContaining([first, second]),
    );
    expect(closed.body.result.candidates).toEqual(
      expect.arrayContaining([
        { candidateId: first, voteCount: winningVotes },
        { candidateId: second, voteCount: winningVotes },
        { candidateId: third, voteCount: 0 },
      ]),
    );
    await ballot(host.cookie, [third]).expect(409);
    await confirm(late.cookie, first).expect(403);
    await confirm(host.cookie, third).expect(400);
    const confirmations = await Promise.all([
      confirm(host.cookie, first).expect(200),
      confirm(host.cookie, second).expect(200),
    ]);
    expect(confirmations[0].body).toEqual(confirmations[1].body);
    const winner = confirmations[0].body.candidateId;
    expect([first, second]).toContain(winner);
    expect(
      await prisma.meeting.findUnique({ where: { id: host.meetingId } }),
    ).toMatchObject({
      status: 'CONFIRMED',
      confirmedCandidateId: winner,
      confirmedPlaceName: places.find(({ id }) => id === winner)?.name,
    });
  });

  it('투표 시작 전 가입했지만 취향 입력을 마치지 않은 멤버도 투표할 수 있다', async () => {
    const host = await createSpace(2);
    const member1 = await join(host.root, '멤버1');
    const member2 = await join(host.root, '멤버2');
    const candidate = await prisma.placeCandidate.create({
      data: {
        ...location,
        name: '후보 장소',
        sourceType: 'USER',
        meetingId: host.meetingId,
      },
    });
    await save(host.root, member1.cookie).expect(200);
    await save(host.root, member2.cookie).expect(200);

    const ballotPath = host.startPath.replace(/\/start$/, '/ballot');
    await request(app.getHttpServer())
      .put(ballotPath)
      .set('Cookie', host.cookie)
      .send({ candidateIds: [candidate.id] })
      .expect(200);
  });

  it('마감 시각부터 제출을 거부하고 유효표가 없는 회차도 자동으로 마감한다', async () => {
    const host = await createSpace();
    const member = await join(host.root);
    await save(host.root, host.cookie, proposedPlace).expect(200);
    await save(host.root, member.cookie).expect(200);
    await start(host.startPath, host.cookie).expect(200);
    const before = await list(host.root, host.cookie).expect(200);
    const candidateId = before.body.candidates[0].id;
    await prisma.meeting.update({
      where: { id: host.meetingId },
      data: {
        votingStartedAt: new Date(Date.now() - 49 * 60 * 60 * 1000),
        votingEndsAt: null,
      },
    });
    const root = host.startPath.replace(/\/start$/, '');
    await request(app.getHttpServer())
      .put(`${root}/ballot`)
      .set('Cookie', host.cookie)
      .send({ candidateIds: [candidateId] })
      .expect(409);
    await Promise.all([
      votingService.closeExpiredMeetings(),
      votingService.closeExpiredMeetings(),
    ]);
    const closed = await list(host.root, host.cookie).expect(200);
    expect(closed.body).toMatchObject({
      meetingStatus: 'VOTE_CLOSED',
      confirmedCandidateId: null,
      result: {
        candidates: [{ candidateId, voteCount: 0 }],
        winningCandidateIds: [],
      },
    });
    await request(app.getHttpServer())
      .post(`${root}/confirm`)
      .set('Cookie', host.cookie)
      .send({ candidateId })
      .expect(409);
  });
});
