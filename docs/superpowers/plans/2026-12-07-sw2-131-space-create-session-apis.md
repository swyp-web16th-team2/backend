# SW2-131 1순위 API (`POST /api/spaces`, `GET /api/spaces/:roomId`, `GET /api/me`) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모임 공간 생성(`POST /api/spaces`), 초대장/모임 상태 조회(`GET /api/spaces/:roomId`), 세션 기반 내 프로필 조회(`GET /api/me`) API를 구현하고 테스트한다.

**Architecture:** `AuthModule`(PIN `scrypt` 해시·세션 토큰/쿠키·가드·`MeController`)과 `SpaceModule`(`SpaceController`·`SpaceService`·`SpaceRepository`)을 분리한다. Controller는 `ZodValidationPipe`로 입력을 검증하고 엔티티를 응답 DTO로 명시적 필드 매핑하며, Service는 `@Transactional()` 경계와 업무 규칙만 담당하고, Prisma 접근은 `*.repository.ts`에만 둔다.

**Tech Stack:** NestJS 12, TypeScript, Prisma 7 (`@nestjs-cls/transactional`), Zod 4, `@nestjs/swagger`, Vitest, Supertest, Node `node:crypto` (`scrypt`, `randomBytes`, `createHash`, `timingSafeEqual`).

**Spec:** Notion `SWYP 웹 16기 2팀 / 기능 명세_2팀` (`FEAT-001`, `FEAT-002`, `FEAT-003`, `FEAT-013`, `SPEC-001`, `SPEC-002`, `SPEC-003`), `backend/docs/architecture.md`, `backend/prisma/schema.prisma`.

## Global Constraints

- `Controller → Service → Repository → PrismaService(TransactionHost)` 계층 준수.
- `generated/prisma`, `@prisma/`, `prisma.service` 문자열은 `*.repository.ts`, `*.repository.spec.ts`, `src/db/**`, `test/**` 밖(주석 포함)에 절대 등장하지 않는다.
- 응답 DTO는 `{ ...entity }` 스프레드 금지, 모든 필드를 1개씩 명시 매핑하고 `pinHash`·`tokenHash`는 절대 반환하지 않는다.
- 모든 입력 검증 실패는 `ZodValidationPipe`로 `400 VALIDATION_ERROR` 반환.
- `spaceName`·`nickname` 글자 수(2~8자)는 이모지·특수문자(`SPEC-001`)를 정확히 세기 위해 `Intl.Segmenter` 그래핌 클러스터 기준으로 검증한다.
- 세션 쿠키: `swyp_session`, `HttpOnly`, `SameSite` 기본 `Lax`(`SESSION_COOKIE_SAME_SITE=lax|strict|none` 전환 가능), `Path=/api`, `Secure: sameSite === 'none' || (NODE_ENV !== 'development' && NODE_ENV !== 'test')`, TTL 7일(사용 시 갱신, 절대 상한 30일).
- `PIN_PEPPER`: `NODE_ENV`가 `development`·`test`가 아니면(미설정 포함) 미설정 시 PIN 해시/검증 호출 시 `503 PIN_PEPPER_NOT_CONFIGURED`로 fail-closed(앱 부팅·`/health`는 중단하지 않음).
- `Dockerfile`이 `node:22-alpine` + `--ignore-scripts`이므로 네이티브 C++ 애드온(`argon2`, `bcrypt`)을 추가하지 않고 `node:crypto` `scrypt`를 사용한다.

## Review Focus

- `POST /api/spaces`에 이모지 포함 8자 `spaceName`/`nickname`이 들어왔을 때 그래핌 수 8자 이하면 통과하고 9자 이상이면 `400 VALIDATION_ERROR`가 나야 한다.
- `POST /api/spaces`가 트랜잭션 중간에 실패하면 `space`, `profile`, `meeting`, `session` 어느 행도 DB에 남지 않아야 한다.
- `GET /api/spaces/:roomId`에 잘못된 UUID 형식이 오면 `400 VALIDATION_ERROR`, 존재하지 않는 UUID가 오면 `404 SPACE_NOT_FOUND`를 반환하고 공간 정보를 노출하지 않아야 한다.
- `GET /api/me`에 쿠키가 없거나 만료·위조된 `swyp_session`이 오면 `401 UNAUTHORIZED`와 함께 `swyp_session` 쿠키를 삭제(`Max-Age=0` / `Expires=epoch`)해야 한다.
- 모든 응답 JSON(단건·중첩 객체)에 `pinHash`, `tokenHash`, `ownerProfileId` 등 내부 컬럼이 포함되지 않아야 한다(e2e 응답 모양 테스트).

---

### Task 1: PIN 해시(`scrypt` + pepper) 및 세션 토큰/쿠키 유틸리티 (`Auth` 기반)

**Files:**
- Create: `src/modules/auth/pin-hash.ts`
- Create: `src/modules/auth/session-token.ts`
- Create: `src/modules/auth/session-cookie.ts`
- Modify: `.env.example` (optional `PIN_PEPPER` 안내 추가)
- Test: `src/modules/auth/pin-hash.spec.ts`
- Test: `src/modules/auth/session-token.spec.ts`

**Interfaces:**
- Produces:
  - `hashPin(pin: string, options?: { pepper?: string; nodeEnv?: string }): Promise<string>`
  - `verifyPin(pin: string, storedHash: string, options?: { pepper?: string; nodeEnv?: string }): Promise<boolean>`
  - `generateSessionToken(): { rawToken: string; tokenHash: string }`
  - `hashSessionToken(rawToken: string): string`
  - `SESSION_COOKIE_NAME = 'swyp_session'`, `SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000`
  - `setSessionCookie(res: Response, rawToken: string, options?: { nodeEnv?: string; expiresAt?: Date }): void`
  - `clearSessionCookie(res: Response, options?: { nodeEnv?: string }): void`

- [ ] **Step 1: Write failing unit tests for PIN hashing and session token generation**
  - `pin-hash.spec.ts`: verifies `hashPin` returns `scrypt$...` format, `verifyPin` returns `true` for matching 4-digit PIN and `false` for wrong PIN/corrupted hash, and throws `503` `AppException` when `nodeEnv === 'production'` without `pepper`.
  - `session-token.spec.ts`: verifies `generateSessionToken` produces >=32-byte base64url `rawToken` and 64-hex SHA-256 `tokenHash`, and `hashSessionToken(rawToken) === tokenHash`.
- [ ] **Step 2: Run unit tests to verify failure**
  - Run: `pnpm test src/modules/auth/`
  - Expected: FAIL (`Cannot find module './pin-hash.js'`).
- [ ] **Step 3: Implement `pin-hash.ts`, `session-token.ts`, `session-cookie.ts` and update `.env.example`**
  - Use `crypto.scrypt` (`N=16384, r=8, p=1, keylen=64`) with 16-byte random salt and HMAC-SHA256(pepper, pin) input; verify with `crypto.timingSafeEqual`.
  - Use `crypto.randomBytes(32).toString('base64url')` and SHA-256 hex digest for session tokens.
- [ ] **Step 4: Run unit tests to verify pass**
  - Run: `pnpm test src/modules/auth/`
  - Expected: PASS.

---

### Task 2: `AuthModule` — `SessionRepository`, `SessionService`, `SessionAuthGuard`, `GET /api/me`

**Files:**
- Create: `src/modules/auth/auth.entity.ts`
- Create: `src/modules/auth/session.repository.ts`
- Create: `src/modules/auth/session.service.ts`
- Create: `src/modules/auth/session-auth.guard.ts`
- Create: `src/modules/auth/current-session.decorator.ts`
- Create: `src/modules/auth/dto/me.response.dto.ts`
- Create: `src/modules/auth/me.controller.ts`
- Create: `src/modules/auth/auth.module.ts`
- Test: `src/modules/auth/session.service.spec.ts`
- Test: `src/modules/auth/me.controller.spec.ts`

**Interfaces:**
- Consumes: `hashSessionToken`, `generateSessionToken`, `SESSION_COOKIE_NAME`, `SESSION_TTL_MS`, `setSessionCookie`, `clearSessionCookie` from Task 1.
- Produces:
  - `AuthenticatedSession` entity (`sessionId`, `profileId`, `spaceId`, `nickname`, `photoUrl`, `isHost`, `joinedAt`, `spaceName`, `latestMeeting` with `myInput` completion flags)
  - `SessionService.createSessionForProfile(profileId: string): Promise<{ rawToken: string; expiresAt: Date }>`
  - `SessionService.authenticateAndTouch(rawToken: string): Promise<AuthenticatedSession>`
  - `SessionAuthGuard` attaching `request.authSession` (and clearing `swyp_session` cookie on `401 UNAUTHORIZED`)
  - `GET /api/me` endpoint returning explicit `MeResponseDto`

- [ ] **Step 1: Write failing unit tests for `SessionService` and `MeController`**
  - `session.service.spec.ts`: mocks `SessionRepository`; tests `createSessionForProfile`, valid token authentication + sliding TTL refresh, expired session throws `401 UNAUTHORIZED`, missing token throws `401 UNAUTHORIZED`.
  - `me.controller.spec.ts`: verifies `GET /api/me` maps `AuthenticatedSession` to exact `MeResponseDto` without leaking extra properties.
- [ ] **Step 2: Run unit tests to verify failure**
  - Run: `pnpm test src/modules/auth/`
  - Expected: FAIL.
- [ ] **Step 3: Implement `auth.entity.ts`, `session.repository.ts`, `session.service.ts`, `session-auth.guard.ts`, `current-session.decorator.ts`, `dto/me.response.dto.ts`, `me.controller.ts`, `auth.module.ts`**
  - Remember: only `session.repository.ts` imports `PrismaService` / `TransactionHost<TransactionalAdapterPrisma<PrismaService>>`.
  - In `SessionRepository`, map Prisma result explicitly to `AuthenticatedSession` entity.
  - Add Swagger decorators (`@ApiTags('Auth')`, `@ApiCookieAuth('swyp_session')`, `@ApiOkResponse`, `@ApiUnauthorizedResponse`) on `MeController`.
- [ ] **Step 4: Run unit tests to verify pass**
  - Run: `pnpm test src/modules/auth/`
  - Expected: PASS.

---

### Task 3: `SpaceModule` — `POST /api/spaces`, `GET /api/spaces/:roomId` 및 `AppModule` 등록

**Files:**
- Create: `src/common/validation/grapheme-length.ts` (shared helper for 2~8 grapheme validation using `Intl.Segmenter`)
- Create: `src/modules/space/space.entity.ts`
- Create: `src/modules/space/space.repository.ts`
- Create: `src/modules/space/space.service.ts`
- Create: `src/modules/space/dto/create-space.request.dto.ts`
- Create: `src/modules/space/dto/space.response.dto.ts`
- Create: `src/modules/space/space.controller.ts`
- Create: `src/modules/space/space.module.ts`
- Modify: `src/app.module.ts` (import `AuthModule`, `SpaceModule`)
- Test: `src/modules/space/space.service.spec.ts`
- Test: `src/modules/space/space.controller.spec.ts`

**Interfaces:**
- Consumes: `hashPin`, `setSessionCookie` (Task 1), `SessionService` (Task 2).
- Produces:
  - `POST /api/spaces` (`201 Created`, sets `swyp_session` cookie, returns `CreateSpaceResponseDto`)
  - `GET /api/spaces/:roomId` (`200 OK`, returns `SpaceInfoResponseDto`, or `404 SPACE_NOT_FOUND` / `400 VALIDATION_ERROR`)

- [ ] **Step 1: Write failing unit tests for `SpaceService` and `SpaceController`**
  - `space.service.spec.ts`: mocks `SpaceRepository`, `SessionService`, and `hashPin`; tests `createSpace` creates space+profile+owner+meeting+session and returns entity, `getSpaceInfo` returns space+host+latest meeting summary, `getSpaceInfo` throws `404 SPACE_NOT_FOUND` when missing.
  - `space.controller.spec.ts`: tests `createSpace` calls `setSessionCookie` and maps response DTO fields strictly, and `getSpaceInfo` maps `SpaceInfoResponseDto`.
- [ ] **Step 2: Run unit tests to verify failure**
  - Run: `pnpm test src/modules/space/`
  - Expected: FAIL.
- [ ] **Step 3: Implement `grapheme-length.ts`, `space.entity.ts`, `space.repository.ts`, `space.service.ts`, DTOs, `space.controller.ts`, `space.module.ts`, and register in `app.module.ts`**
  - `SpaceService.createSpace` is decorated with `@Transactional()`.
  - `SpaceController` uses `@Body({ schema: createSpaceRequestSchema, pipes: [new ZodValidationPipe(createSpaceRequestSchema)] })` and `@Param('roomId', new ZodValidationPipe(roomIdParamSchema))` with Swagger decorators.
- [ ] **Step 4: Run unit tests to verify pass**
  - Run: `pnpm test src/modules/space/`
  - Expected: PASS.

---

### Task 4: E2E 테스트(실제 DB, 응답 모양 검증, 트랜잭션 롤백, Swagger 문서) 및 전체 검증

**Files:**
- Create: `test/space-session.e2e-spec.ts`

**Interfaces:**
- Tests real HTTP endpoints via `setupApp` + local Postgres:
  - `POST /api/spaces` success (`201`, cookie flags `HttpOnly`, `SameSite=Lax`, `Path=/api`, exact response shape without `pinHash`/`tokenHash`, emoji 8-grapheme name accepted)
  - `POST /api/spaces` validation failures (`400 VALIDATION_ERROR` for >8 graphemes, bad PIN, members <2 or >8, invalid ISO date)
  - `POST /api/spaces` transaction rollback on simulated failure mid-create (no orphan `space`/`profile`/`meeting`/`session` rows)
  - `GET /api/spaces/:roomId` success (`200`, exact shape, `currentMembers: 1`, `isFull: false`, `status: 'COLLECTING'`), unknown UUID (`404 SPACE_NOT_FOUND`), invalid UUID (`400 VALIDATION_ERROR`)
  - `GET /api/me` with valid cookie (`200`, exact shape, updates `lastSeenAt`), missing cookie (`401 UNAUTHORIZED`), expired/invalid cookie (`401 UNAUTHORIZED` + clears `swyp_session` cookie)
  - `/api/docs-json` includes `/api/spaces`, `/api/spaces/{roomId}`, `/api/me` schemas

- [ ] **Step 1: Write e2e test suite `test/space-session.e2e-spec.ts` (cleaning test rows in `afterEach`/`afterAll` only when local DB)**
- [ ] **Step 2: Run full verification suite**
  - Run: `pnpm run format && pnpm run lint && pnpm run typecheck && pnpm run build && pnpm test && pnpm run test:e2e`
  - Also run CI Prisma import check (`git ls-files src test | grep -vE '^src/generated/|^src/db/|^src/infra/db/|^test/|\.repository(\.spec)?\.ts$' | xargs grep -nE 'generated/prisma|@prisma/|prisma\.service'`).
  - Expected: All checks and tests PASS (`0 errors`, `0 warnings`).
- [ ] **Step 3: Commit, run OpenQodex review, push & open PR**
