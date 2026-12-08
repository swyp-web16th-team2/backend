import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

function sessionCookie(setCookieHeader: unknown): string {
  const headers = Array.isArray(setCookieHeader)
    ? (setCookieHeader as string[])
    : [String(setCookieHeader)];
  const header = headers.find((h) => h.startsWith('swyp_session='));
  expect(header).toBeDefined();
  return header ?? '';
}

describe.skipIf(!isLocalDb)('Space Inputs API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: RedisService;
  let rateLimitGuard: RateLimitGuard;
  const createdSpaceIds: string[] = [];

  async function clearRateLimits(): Promise<void> {
    rateLimitGuard.clearMemoryBuckets();
    if (redis.configured) {
      await redis.del(
        'ratelimit:space-create:127.0.0.1',
        'ratelimit:space-create:::1',
        'ratelimit:space-join:127.0.0.1',
        'ratelimit:space-join:::1',
        'ratelimit:space-inputs-read:127.0.0.1',
        'ratelimit:space-inputs-read:::1',
      );
    }
  }

  async function createSpace(nickname: string) {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: '강남번개',
        scheduledAt: '2026-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: { nickname, pin: '1234' },
      })
      .expect(201);
    const body = res.body as {
      spaceId: string;
      meeting: { id: string };
      profile: { id: string };
    };
    createdSpaceIds.push(body.spaceId);
    return {
      spaceId: body.spaceId,
      meetingId: body.meeting.id,
      profileId: body.profile.id,
      cookie: sessionCookie(res.headers['set-cookie']),
    };
  }

  async function join(spaceId: string, nickname: string) {
    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({ nickname, pin: '5678' })
      .expect(201);
    return {
      profileId: (res.body as { profile: { id: string } }).profile.id,
      cookie: sessionCookie(res.headers['set-cookie']),
    };
  }

  async function seedInput(
    spaceId: string,
    meetingId: string,
    profileId: string,
    at: Date,
    complete = true,
  ) {
    await prisma.meetingParticipantInput.create({
      data: {
        spaceId,
        meetingId,
        profileId,
        startingPointName: '강남역',
        startingPointCompletedAt: at,
        tasteCompletedAt: at,
        placeProposalCompletedAt: complete ? at : null,
      },
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
    rateLimitGuard = moduleRef.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    await clearRateLimits();
    if (createdSpaceIds.length > 0) {
      await prisma.space.deleteMany({
        where: { id: { in: createdSpaceIds.splice(0) } },
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('401·400·403', async () => {
    const a = await createSpace('방장A');
    const b = await createSpace('방장B');
    await request(app.getHttpServer())
      .get(`/api/spaces/${a.spaceId}/inputs`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/spaces/not-a-uuid/inputs')
      .set('Cookie', a.cookie)
      .expect(400);
    const cross = await request(app.getHttpServer())
      .get(`/api/spaces/${a.spaceId}/inputs`)
      .set('Cookie', b.cookie)
      .expect(403);
    expect(cross.body).toMatchObject({ code: 'SPACE_ACCESS_DENIED' });
  });

  it('3단계 완료 멤버만 모임장 우선·완료순으로 반환하고 isMe를 표시한다', async () => {
    const host = await createSpace('모임장');
    const m1 = await join(host.spaceId, '멤버1');
    const m2 = await join(host.spaceId, '멤버2');
    await join(host.spaceId, '미입력');

    await seedInput(
      host.spaceId,
      host.meetingId,
      m1.profileId,
      new Date('2026-12-07T01:00:00.000Z'),
    );
    await seedInput(
      host.spaceId,
      host.meetingId,
      host.profileId,
      new Date('2026-12-07T02:00:00.000Z'),
    );
    // 장소 제안 단계 미완료 → 제외
    await seedInput(
      host.spaceId,
      host.meetingId,
      m2.profileId,
      new Date('2026-12-07T00:30:00.000Z'),
      false,
    );

    const res = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/inputs`)
      .set('Cookie', m1.cookie)
      .expect(200);

    expect(res.body).toMatchObject({
      spaceId: host.spaceId,
      meetingId: host.meetingId,
      meetingStatus: 'COLLECTING',
      expectedMembers: 4,
      currentMembers: 4,
      completedMembers: 2,
      canStartVoting: true,
      sharedAt: null,
      votingAutoStartAt: null,
    });
    const members = (res.body as { members: Record<string, unknown>[] })
      .members;
    expect(members).toEqual([
      expect.objectContaining({
        profileId: host.profileId,
        isHost: true,
        isMe: false,
        startingPointName: '강남역',
        completedAt: '2026-12-07T02:00:00.000Z',
      }),
      expect.objectContaining({
        profileId: m1.profileId,
        isHost: false,
        isMe: true,
        completedAt: '2026-12-07T01:00:00.000Z',
      }),
    ]);
  });

  it('완료 멤버가 1명이면 canStartVoting=false', async () => {
    const host = await createSpace('모임장');
    await seedInput(host.spaceId, host.meetingId, host.profileId, new Date());
    const res = await request(app.getHttpServer())
      .get(`/api/spaces/${host.spaceId}/inputs`)
      .set('Cookie', host.cookie)
      .expect(200);
    expect(res.body).toMatchObject({
      completedMembers: 1,
      canStartVoting: false,
    });
  });
});
