import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { RateLimitGuard } from './../src/common/guards/rate-limit.guard.js';
import { PrismaService } from './../src/db/prisma.service.js';
import { RedisService } from './../src/redis/redis.service.js';
import { setupApp } from './../src/setup-app.js';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb =
  /^postgres(ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

function extractSessionCookie(setCookieHeader: unknown): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader.filter((v): v is string => typeof v === 'string')
    : typeof setCookieHeader === 'string'
      ? [setCookieHeader]
      : [];
  const sessionHeader = headers.find((h) => h.startsWith('moit_session='));
  expect(sessionHeader).toBeDefined();
  const match = /^moit_session=([^;]+)/.exec(sessionHeader ?? '');
  expect(match?.[1]).toBeTruthy();
  return `moit_session=${match?.[1] ?? ''}`;
}

interface CreatedSpaceBody {
  spaceId: string;
  spaceName: string;
  meeting: {
    id: string;
    name: string;
    scheduledAt: string;
    expectedMembers: number;
    currentMembers: number;
    status: string;
    createdAt: string;
    sharedAt: string | null;
    votingAutoStartAt: string | null;
  };
  profile: {
    id: string;
    nickname: string;
    photoUrl: string | null;
    isHost: boolean;
  };
}

interface JoinedSpaceBody {
  spaceId: string;
  profile: {
    id: string;
    nickname: string;
    photoUrl: string | null;
    isHost: boolean;
  };
}

interface MeBody {
  profile: {
    id: string;
    spaceId: string;
    nickname: string;
    photoUrl: string | null;
    isHost: boolean;
    joinedAt: string;
  };
  space: {
    id: string;
    name: string;
  };
  meeting: {
    id: string;
    name: string;
    scheduledAt: string;
    expectedMembers: number;
    currentMembers: number;
    status: string;
    createdAt: string;
    sharedAt: string | null;
    votingAutoStartAt: string | null;
    myInput: {
      startingPointCompleted: boolean;
      tasteCompleted: boolean;
      placeProposalCompleted: boolean;
    };
  } | null;
}

describe.skipIf(!isLocalDb)('Profile & Space Settings API (e2e)', () => {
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
        'ratelimit:me-profile-patch:127.0.0.1',
        'ratelimit:me-profile-patch:::1',
        'ratelimit:space-settings-patch:127.0.0.1',
        'ratelimit:space-settings-patch:::1',
      );
    }
  }

  async function createSpaceWithHost(input?: {
    spaceName?: string;
    hostNickname?: string;
    photoUrl?: string | null;
    scheduledAt?: string;
  }): Promise<{
    spaceId: string;
    meetingId: string;
    hostProfileId: string;
    hostCookie: string;
  }> {
    const res = await request(app.getHttpServer())
      .post('/api/spaces')
      .send({
        spaceName: input?.spaceName ?? '대학동기',
        scheduledAt: input?.scheduledAt ?? '2099-12-20T18:00:00+09:00',
        expectedMembers: 4,
        host: {
          nickname: input?.hostNickname ?? '윤하',
          pin: '0123',
          photoUrl:
            input?.photoUrl !== undefined
              ? input.photoUrl
              : 'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/00000000-0000-4000-8000-000000000000.png',
        },
      })
      .expect(201);

    const body = res.body as CreatedSpaceBody;
    createdSpaceIds.push(body.spaceId);
    return {
      spaceId: body.spaceId,
      meetingId: body.meeting.id,
      hostProfileId: body.profile.id,
      hostCookie: extractSessionCookie(res.headers['set-cookie']),
    };
  }

  async function joinSpaceMember(
    spaceId: string,
    nickname = '민수',
    photoUrl:
      | string
      | null = 'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/33333333-3333-4333-8333-333333333333.png',
  ): Promise<{ profileId: string; memberCookie: string }> {
    const res = await request(app.getHttpServer())
      .post(`/api/spaces/${spaceId}/profiles`)
      .send({
        nickname,
        pin: '4567',
        photoUrl,
      })
      .expect(201);

    const body = res.body as JoinedSpaceBody;
    return {
      profileId: body.profile.id,
      memberCookie: extractSessionCookie(res.headers['set-cookie']),
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app, {
      swagger: { user: '', password: '', nodeEnv: 'test' },
    });
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(RedisService);
    rateLimitGuard = moduleRef.get(RateLimitGuard);
    await clearRateLimits();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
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

  describe('PATCH /api/me', () => {
    it('비인증 요청은 401 UNAUTHENTICATED를 반환한다', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/me')
        .send({ nickname: '새이름' })
        .expect(401);

      expect(res.body).toEqual({
        code: 'UNAUTHENTICATED',
        message: expect.any(String),
      });
    });

    it('빈 본문, 1글자 닉네임, 빈 문자열/잘못된 photoUrl은 400 VALIDATION_ERROR를 반환한다', async () => {
      const { hostCookie } = await createSpaceWithHost();

      const invalidBodies: Array<Record<string, unknown>> = [
        {},
        { nickname: '가' },
        { nickname: '가나다라마바사아자' },
        { photoUrl: '' },
        { photoUrl: 'ftp://example.com/photo.png' },
        { photoUrl: 'not-a-url' },
        { photoUrl: 'https://example.com/tracker.png' },
        {
          photoUrl:
            'http://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/a.png',
        },
        {
          photoUrl:
            'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/a.png?leak=1',
        },
      ];

      for (const body of invalidBodies) {
        const res = await request(app.getHttpServer())
          .patch('/api/me')
          .set('Cookie', hostCookie)
          .send(body)
          .expect(400);

        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
      }
    });

    it('닉네임만 수정·사진만 수정·본인 닉네임 재전송·사진 null 초기화를 모두 지원하고 조회 API에 반영한다', async () => {
      const { spaceId, hostProfileId, hostCookie } = await createSpaceWithHost({
        hostNickname: '윤하',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/44444444-4444-4444-8444-444444444444.png',
      });

      const nickRes = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Cookie', hostCookie)
        .send({ nickname: '윤하수정' })
        .expect(200);

      const nickBody = nickRes.body as MeBody;
      expect(nickBody.profile).toEqual({
        id: hostProfileId,
        spaceId,
        nickname: '윤하수정',
        photoUrl:
          'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/44444444-4444-4444-8444-444444444444.png',
        isHost: true,
        joinedAt: expect.any(String),
      });

      const sameNickAndPhotoRes = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Cookie', hostCookie)
        .send({
          nickname: '윤하수정',
          photoUrl:
            'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/55555555-5555-4555-8555-555555555555.png',
        })
        .expect(200);

      expect((sameNickAndPhotoRes.body as MeBody).profile.nickname).toBe(
        '윤하수정',
      );
      expect((sameNickAndPhotoRes.body as MeBody).profile.photoUrl).toBe(
        'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/55555555-5555-4555-8555-555555555555.png',
      );

      const clearPhotoRes = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Cookie', hostCookie)
        .send({ photoUrl: null })
        .expect(200);

      expect((clearPhotoRes.body as MeBody).profile.photoUrl).toBeNull();
      expect((clearPhotoRes.body as MeBody).profile.nickname).toBe('윤하수정');

      const meRes = await request(app.getHttpServer())
        .get('/api/me')
        .set('Cookie', hostCookie)
        .expect(200);

      expect((meRes.body as MeBody).profile).toMatchObject({
        id: hostProfileId,
        nickname: '윤하수정',
        photoUrl: null,
      });

      const profilesRes = await request(app.getHttpServer())
        .get(`/api/spaces/${spaceId}/profiles`)
        .expect(200);

      expect(
        (
          profilesRes.body as {
            profiles: Array<{
              id: string;
              nickname: string;
              photoUrl: string | null;
            }>;
          }
        ).profiles,
      ).toEqual([
        expect.objectContaining({
          id: hostProfileId,
          nickname: '윤하수정',
          photoUrl: null,
        }),
      ]);
    });

    it('같은 공간의 다른 멤버 닉네임과 충돌하면 409 NICKNAME_TAKEN을 반환한다 (순차 및 동시 요청)', async () => {
      const { spaceId, hostCookie } = await createSpaceWithHost({
        hostNickname: '윤하',
      });
      const { memberCookie } = await joinSpaceMember(spaceId, '민수');
      const { memberCookie: thirdCookie } = await joinSpaceMember(
        spaceId,
        '지영',
      );

      const seqConflict = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Cookie', memberCookie)
        .send({ nickname: '윤하' })
        .expect(409);

      expect(seqConflict.body).toEqual({
        code: 'NICKNAME_TAKEN',
        message: expect.any(String),
      });

      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .patch('/api/me')
          .set('Cookie', memberCookie)
          .send({ nickname: '동시타겟' }),
        request(app.getHttpServer())
          .patch('/api/me')
          .set('Cookie', thirdCookie)
          .send({ nickname: '동시타겟' }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const conflictRes = resA.status === 409 ? resA : resB;
      expect((conflictRes.body as { code: string }).code).toBe(
        'NICKNAME_TAKEN',
      );

      expect(hostCookie).toBeTruthy();
    });
  });

  describe('PATCH /api/spaces/:roomId', () => {
    it('비인증 요청은 401 UNAUTHENTICATED를 반환한다', async () => {
      const { spaceId } = await createSpaceWithHost();

      const res = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .send({ spaceName: '새공간' })
        .expect(401);

      expect((res.body as { code: string }).code).toBe('UNAUTHENTICATED');
    });

    it('잘못된 roomId UUID, 빈 본문, 9자 이름, 오프셋 없는 일시는 400 VALIDATION_ERROR를 반환한다', async () => {
      const { spaceId, hostCookie } = await createSpaceWithHost();

      await request(app.getHttpServer())
        .patch('/api/spaces/not-a-uuid')
        .set('Cookie', hostCookie)
        .send({ spaceName: '새공간' })
        .expect(400);

      const invalidPayloads: Array<Record<string, unknown>> = [
        {},
        { spaceName: '가' },
        { spaceName: '가나다라마바사아자' },
        { meetingName: '가나다라마바사아자' },
        { scheduledAt: '2026-12-25T18:00:00' },
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app.getHttpServer())
          .patch(`/api/spaces/${spaceId}`)
          .set('Cookie', hostCookie)
          .send(payload)
          .expect(400);

        expect((res.body as { code: string }).code).toBe('VALIDATION_ERROR');
      }
    });

    it('다른 모임 공간의 모임장은 403 SPACE_ACCESS_DENIED, 같은 공간의 일반 모임원은 403 HOST_ONLY_ACTION을 반환한다', async () => {
      const { spaceId } = await createSpaceWithHost({ hostNickname: '방장A' });
      const { memberCookie } = await joinSpaceMember(spaceId, '멤버A');
      const { hostCookie: otherHostCookie } = await createSpaceWithHost({
        spaceName: '다른공간',
        hostNickname: '방장B',
      });

      const otherSpaceRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', otherHostCookie)
        .send({ spaceName: '탈취시도' })
        .expect(403);

      expect((otherSpaceRes.body as { code: string }).code).toBe(
        'SPACE_ACCESS_DENIED',
      );

      const memberRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', memberCookie)
        .send({ spaceName: '멤버변경' })
        .expect(403);

      expect((memberRes.body as { code: string }).code).toBe(
        'HOST_ONLY_ACTION',
      );
    });

    it('모임장은 COLLECTING과 CONFIRMED 상태에서 spaceName, meetingName, scheduledAt을 부분·전체 수정할 수 있다', async () => {
      const { spaceId, meetingId, hostCookie } = await createSpaceWithHost({
        spaceName: '대학동기',
        scheduledAt: '2099-12-20T18:00:00+09:00',
      });

      const partialRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({ spaceName: '우정모임' })
        .expect(200);

      expect(partialRes.body).toEqual({
        spaceId,
        spaceName: '우정모임',
        meeting: {
          id: meetingId,
          name: '대학동기',
          scheduledAt: '2099-12-20T09:00:00.000Z',
          expectedMembers: 4,
          currentMembers: 1,
          status: 'COLLECTING',
          createdAt: expect.any(String),
          sharedAt: null,
          votingAutoStartAt: null,
          isVotingCompleted: false,
          votingStartedAt: null,
          votingEndsAt: null,
          votingEndedAt: null,
          confirmedAt: null,
        },
      });

      await prisma.meeting.update({
        where: { id: meetingId },
        data: { status: 'CONFIRMED' },
      });

      const confirmedRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({
          meetingName: '강남번개',
          scheduledAt: '2099-12-25T19:30:00+09:00',
        })
        .expect(200);

      expect(confirmedRes.body).toEqual({
        spaceId,
        spaceName: '우정모임',
        meeting: {
          id: meetingId,
          name: '강남번개',
          scheduledAt: '2099-12-25T10:30:00.000Z',
          expectedMembers: 4,
          currentMembers: 1,
          status: 'CONFIRMED',
          createdAt: expect.any(String),
          sharedAt: null,
          votingAutoStartAt: null,
          isVotingCompleted: true,
          votingStartedAt: null,
          votingEndsAt: null,
          votingEndedAt: null,
          confirmedAt: null,
        },
      });

      const inviteRes = await request(app.getHttpServer())
        .get(`/api/spaces/${spaceId}`)
        .expect(200);

      expect(inviteRes.body).toMatchObject({
        spaceId,
        spaceName: '우정모임',
        meeting: {
          id: meetingId,
          name: '강남번개',
          scheduledAt: '2099-12-25T10:30:00.000Z',
          status: 'CONFIRMED',
          isVotingCompleted: true,
          votingStartedAt: null,
          votingEndsAt: null,
          votingEndedAt: null,
          confirmedAt: null,
        },
      });

      const meRes = await request(app.getHttpServer())
        .get('/api/me')
        .set('Cookie', hostCookie)
        .expect(200);

      expect((meRes.body as MeBody).space.name).toBe('우정모임');
      expect((meRes.body as MeBody).meeting).toMatchObject({
        id: meetingId,
        name: '강남번개',
        scheduledAt: '2099-12-25T10:30:00.000Z',
        status: 'CONFIRMED',
        isVotingCompleted: true,
        votingStartedAt: null,
        votingEndsAt: null,
        votingEndedAt: null,
        confirmedAt: null,
      });
      const pastRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({ scheduledAt: new Date(Date.now() - 60_000).toISOString() })
        .expect(400);

      expect(pastRes.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: expect.arrayContaining([
          expect.objectContaining({ field: 'scheduledAt' }),
        ]),
      });

      const pastExistingAt = new Date(Date.now() - 3_600_000);
      await prisma.meeting.update({
        where: { id: meetingId },
        data: { scheduledAt: pastExistingAt },
      });

      const renameWithSamePastRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({
          meetingName: '이름만변경',
          scheduledAt: pastExistingAt.toISOString(),
        })
        .expect(200);

      expect(renameWithSamePastRes.body).toMatchObject({
        meeting: {
          name: '이름만변경',
          scheduledAt: pastExistingAt.toISOString(),
        },
      });
    });

    it('ENDED 상태 모임에서는 meetingName·scheduledAt 수정 시 409 MEETING_ALREADY_ENDED를 반환하고 spaceName 단독 수정은 허용한다', async () => {
      const { spaceId, meetingId, hostCookie } = await createSpaceWithHost({
        spaceName: '종료공간',
      });

      await prisma.meeting.update({
        where: { id: meetingId },
        data: { status: 'ENDED' },
      });

      const meetingNameConflict = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({ meetingName: '새회차명' })
        .expect(409);

      expect((meetingNameConflict.body as { code: string }).code).toBe(
        'MEETING_ALREADY_ENDED',
      );

      const scheduledAtConflict = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({ scheduledAt: '2099-12-30T18:00:00+09:00' })
        .expect(409);

      expect((scheduledAtConflict.body as { code: string }).code).toBe(
        'MEETING_ALREADY_ENDED',
      );

      const spaceOnlyRes = await request(app.getHttpServer())
        .patch(`/api/spaces/${spaceId}`)
        .set('Cookie', hostCookie)
        .send({ spaceName: '리브랜딩' })
        .expect(200);

      expect(spaceOnlyRes.body).toEqual({
        spaceId,
        spaceName: '리브랜딩',
        meeting: {
          id: meetingId,
          name: '종료공간',
          scheduledAt: '2099-12-20T09:00:00.000Z',
          expectedMembers: 4,
          currentMembers: 1,
          status: 'ENDED',
          createdAt: expect.any(String),
          sharedAt: null,
          votingAutoStartAt: null,
          isVotingCompleted: true,
          votingStartedAt: null,
          votingEndsAt: null,
          votingEndedAt: null,
          confirmedAt: null,
        },
      });
    });
  });

  describe('Swagger OpenAPI 스펙', () => {
    it('GET /api/docs-json에 PATCH /api/me와 PATCH /api/spaces/{roomId}가 등록되어 있다', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/docs-json')
        .expect(200);

      const paths = (
        res.body as { paths?: Record<string, { patch?: unknown }> }
      ).paths;
      expect(paths?.['/api/me']?.patch).toBeDefined();
      expect(paths?.['/api/spaces/{roomId}']?.patch).toBeDefined();
    });
  });
});
