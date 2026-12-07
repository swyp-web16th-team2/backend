# SW2-131 3순위 API (`GET / PUT /api/spaces/:roomId/my-input`) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모임 공간 참여자 본인의 출발 위치(`FEAT-014`), 오늘의 취향 3개(`FEAT-015`), 희망 장소 제안 0~1개(`FEAT-007`/`SPEC-008`)를 단일 트랜잭션으로 저장·덮어쓰고(`PUT`), 저장 내용 및 모임 진행 인원 수(`progress`)를 조회(`GET`)하는 API를 구현한다.

**Architecture:** `SpaceModule` 내부에 `SpaceMyInputController`, `SpaceMyInputService`, `SpaceMyInputRepository`, `dto/my-input.request.dto.ts`, `dto/my-input.response.dto.ts`, `space-my-input.entity.ts`, `space-taste.constants.ts`를 분리한다. 인증은 `AuthModule`의 `SessionAuthGuard`를 재사용하고, `SpaceMyInputService.upsertMyInput`에 `@Transactional()` 경계를 둔다. `PlaceCandidate`의 `externalPlaceId` 중복 방지는 DB 유니크 예외를 catch하지 않고 `createMany(..., { skipDuplicates: true })` + 조회로 처리하며, 최신 `Meeting` 행 잠금(`FOR UPDATE`) 아래 고아 `USER` 후보를 안전하게 정리한다.

**Tech Stack:** NestJS 12, TypeScript, Prisma 7 (`@nestjs-cls/transactional`), Zod 4, `@nestjs/swagger`, Vitest, Supertest.

**Spec:** [2026-12-07-sw2-131-my-input-apis-design.md](file:///Users/purplemac5/PJ/swyp/backend/docs/superpowers/specs/2026-12-07-sw2-131-my-input-apis-design.md)

## Global Constraints

- `Controller → Service → Repository → PrismaService(TransactionHost)` 계층 준수.
- `generated/prisma`, `@prisma/`, `prisma.service` 문자열은 `*.repository.ts`, `*.repository.spec.ts`, `src/db/**`, `test/**` 밖(주석 포함)에 절대 등장하지 않는다.
- 응답 DTO는 `{ ...entity }` 스프레드 금지, 모든 필드를 명시 매핑하고 `pinHash`·`tokenHash`·`createdByProfileId` 등 내부/비공개 컬럼을 노출하지 않는다.
- `SessionAuthGuard` 통과 후 `session.profile.spaceId !== roomId`이면 `403 SPACE_ACCESS_DENIED`로 차단한다.
- `PUT /api/spaces/:roomId/my-input`은 최신 모임 상태가 `COLLECTING`일 때만 허용하며(`VOTING`·`VOTE_CLOSED`·`CONFIRMED`·`ENDED`면 `409 MEETING_INPUT_CLOSED`), `Meeting.status`를 자동으로 바꾸지 않는다.

## Review Focus

- 다른 스페이스 세션 쿠키로 `GET` 또는 `PUT /api/spaces/:roomId/my-input`을 호출하면 `403 SPACE_ACCESS_DENIED`가 반환되어야 한다.
- `tastes`가 3개 미만/초과, 중복, 또는 프론트 30종 목록 외 문자열이면 `400 VALIDATION_ERROR`가 반환되어야 한다.
- 두 모임원이 동일한 `externalPlaceId` 장소를 동시(`Promise.all`) 또는 순차 제안해도 `PlaceCandidate`는 1개만 생성되고 두 입력의 `proposedCandidateId`가 같은 후보를 가리켜야 한다.
- 기존에 직접 제안(`USER`)한 장소를 다른 장소로 수정하거나 `proposedPlace: null`(건너뛰기)로 덮어쓰면, 다른 모임원이 참조하지 않는 기존 `USER` 후보만 삭제되고(`proposedByInputs: { none: {} }`), 다른 모임원이 공유 중이면 유지되어야 한다.
- `VOTING`·`VOTE_CLOSED`·`CONFIRMED`·`ENDED` 상태에서는 `PUT /api/spaces/:roomId/my-input`이 `409 MEETING_INPUT_CLOSED`로 거부되고 기존 입력·후보가 변경되지 않아야 하며, `GET /api/spaces/:roomId/my-input`은 조회 가능해야 한다.

---

### Task 1: 취향 상수 · 엔티티 · 요청/응답 DTO (`SpaceModule` 계약)

**Files:**
- Create: `src/modules/space/space-taste.constants.ts`
- Create: `src/modules/space/space-my-input.entity.ts`
- Create: `src/modules/space/dto/my-input.request.dto.ts`
- Create: `src/modules/space/dto/my-input.response.dto.ts`
- Test: `src/modules/space/dto/my-input.request.dto.spec.ts`

**Interfaces:**
- Produces:
  - `FIXED_TASTES` (30개 고정 취향 tuple) in `space-taste.constants.ts`
  - `StartingPointInput`, `ProposedPlaceInput`, `UpsertMyInputCommand`, `MyInputResult` in `space-my-input.entity.ts`
  - `upsertMyInputRequestSchema`, `UpsertMyInputRequestBody` in `dto/my-input.request.dto.ts`
  - `MyInputResponseDto` in `dto/my-input.response.dto.ts`

- [ ] **Step 1: Write failing unit tests for `upsertMyInputRequestSchema` in `src/modules/space/dto/my-input.request.dto.spec.ts`**
  - Valid payload with 3 distinct `FIXED_TASTES`, `proposedPlace` object, and `proposedPlace: null` / omitted passes and trims strings.
  - `tastes` length 2 or 4, duplicate values (`['맛집', '맛집', '카페']`), or unknown taste (`'등산코스'`) fails Zod validation.
  - Out-of-range coordinates (`latitude: 91`, `longitude: -181`), blank `startingPoint.name`, and blank `proposedPlace.externalPlaceId` (`""`) fail Zod validation.
- [ ] **Step 2: Run unit test to verify Red**
  - Run: `pnpm test src/modules/space/dto/my-input.request.dto.spec.ts`
  - Expected: FAIL (`Cannot find module './my-input.request.dto.js'`).
- [ ] **Step 3: Implement constants, entities, request/response DTOs**
  - `space-taste.constants.ts`: export `FIXED_TASTES` matching `frontend/src/entities/space/data/taste.ts`.
  - `space-my-input.entity.ts`: define command & result types (`MyInputResult`, `UpsertMyInputCommand`, etc.).
  - `dto/my-input.request.dto.ts`: define `upsertMyInputRequestSchema` with coordinate bounds, trimmed strings, exact 3 unique `FIXED_TASTES`, optional/nullable `proposedPlace`.
  - `dto/my-input.response.dto.ts`: Swagger `@ApiProperty` classes (`MyInputStartingPointDto`, `MyInputProposedPlaceDto`, `MeetingInputProgressDto`, `MyInputResponseDto` with `nullable: true` where nullable).
- [ ] **Step 4: Run unit test to verify Green**
  - Run: `pnpm test src/modules/space/dto/my-input.request.dto.spec.ts && pnpm run typecheck`
  - Expected: PASS.

---

### Task 2: `SpaceMyInputRepository`, `SpaceMyInputService`, `SpaceMyInputController` & `SpaceModule` 연결

**Files:**
- Create: `src/modules/space/space-my-input.repository.ts`
- Create: `src/modules/space/space-my-input.service.ts`
- Create: `src/modules/space/space-my-input.controller.ts`
- Modify: `src/modules/space/space.module.ts`
- Test: `src/modules/space/space-my-input.service.spec.ts`
- Test: `src/modules/space/space-my-input.controller.spec.ts`

**Interfaces:**
- Consumes: `space-my-input.entity.ts`, `dto/my-input.request.dto.ts`, `dto/my-input.response.dto.ts`, `roomIdParamSchema`, `SessionAuthGuard`, `CurrentSession`, `RateLimitGuard`
- Produces:
  - `SpaceMyInputRepository.findMyInputByProfile(spaceId: string, profileId: string): Promise<MyInputResult | null>`
  - `SpaceMyInputRepository.lockMeetingAndUpsertMyInput(command: UpsertMyInputCommand): Promise<MyInputResult>`
  - `SpaceMyInputService.getMyInput(spaceId: string, profileId: string): Promise<MyInputResult>`
  - `SpaceMyInputService.upsertMyInput(command: UpsertMyInputCommand): Promise<MyInputResult>`
  - `SpaceMyInputController`: `GET /spaces/:roomId/my-input`, `PUT /spaces/:roomId/my-input`

- [ ] **Step 1: Write failing unit tests in `space-my-input.service.spec.ts` and `space-my-input.controller.spec.ts`**
  - Service tests: throws `403 SPACE_ACCESS_DENIED` when `session` space differs (`assertSameSpace` / guard check in controller or service `getMyInput`/`upsertMyInput`), throws `404 MEETING_NOT_FOUND` when `findMyInputByProfile` returns `null`, returns normalized empty/completed `MyInputResult`.
  - Controller tests: `GET` and `PUT` reject `session.profile.spaceId !== roomId` with `403 SPACE_ACCESS_DENIED`, pass trimmed/null-normalized command to service, explicitly map `MyInputResponseDto` with ISO strings and without leaking extra fields.
- [ ] **Step 2: Run unit tests to verify Red**
  - Run: `pnpm test src/modules/space/space-my-input`
  - Expected: FAIL.
- [ ] **Step 3: Implement `SpaceMyInputRepository`, `SpaceMyInputService`, `SpaceMyInputController`, and register in `SpaceModule`**
  - `SpaceMyInputRepository`:
    - `findMyInputByProfile`: finds latest meeting (`orderBy: { createdAt: 'desc' }, take: 1`) + participant input + `completedMembers` count (`startingPointCompletedAt: { not: null }, tasteCompletedAt: { not: null }, placeProposalCompletedAt: { not: null }`), returns mapped `MyInputResult` or `null` if no meeting.
    - `lockMeetingAndUpsertMyInput`: executes `SELECT id FROM "meeting" WHERE space_id = ${command.spaceId}::uuid ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, fetches locked meeting, validates status === `'COLLECTING'` (else throws `409 MEETING_INPUT_CLOSED`), resolves/creates `PlaceCandidate` (`createMany({ skipDuplicates: true })` + `findUnique` when `externalPlaceId` is present; `create` when null), upserts `MeetingParticipantInput`, deletes previous orphaned `USER` candidate via `deleteMany({ where: { id: prevId, meetingId, sourceType: 'USER', proposedByInputs: { none: {} } } })`, queries updated `completedMembers`, and returns `MyInputResult`.
  - `SpaceMyInputService`: validates `spaceId` ownership or receives authorized params, annotates `upsertMyInput` with `@Transactional()`.
  - `SpaceMyInputController`: `@ApiTags('Space')`, `@Controller('spaces/:roomId/my-input')`, `@UseGuards(SessionAuthGuard, RateLimitGuard)` (`get`: 60/min, `put`: 20/min), `@ApiCookieAuth('swyp_session')`, full Swagger annotations (`401`, `403`, `404`, `409`, `429`), checks `session.profile.spaceId === roomId` (`403 SPACE_ACCESS_DENIED`), maps `MyInputResponseDto` explicitly.
- [ ] **Step 4: Run unit tests and static checks to verify Green**
  - Run: `pnpm test src/modules/space/ && pnpm run lint && pnpm run typecheck`
  - Expected: PASS.

---

### Task 3: E2E 통합 테스트 (`test/space-my-input.e2e-spec.ts`), 전체 검증 및 OpenQodex 리뷰 준비

**Files:**
- Create: `test/space-my-input.e2e-spec.ts`

- [ ] **Step 1: Add comprehensive E2E suite in `test/space-my-input.e2e-spec.ts`**
  - Auth/access control: unauthenticated `GET`/`PUT` -> `401`; another space's `swyp_session` -> `403 SPACE_ACCESS_DENIED`.
  - Empty `GET` before submit returns exact initial shape (`completed: false`, `startingPoint: null`, `tastes: []`, `proposedPlace: null`, `placeProposalSkipped: false`, `progress: { expectedMembers, completedMembers: 0 }`) and updates `GET /api/me` `myInput` after `PUT`.
  - Validation errors (`400 VALIDATION_ERROR`): duplicate/missing/invalid taste, invalid lat/lng, malformed `roomId`.
  - Happy path + `PlaceCandidate` dedupe + orphan cleanup:
    - Member 1 saves `startingPoint` + 3 tastes + `proposedPlace` (`externalPlaceId: 'kakao-1'`) -> `progress.completedMembers === 1`, DB has 1 `PlaceCandidate`.
    - Member 2 saves with **same** `externalPlaceId: 'kakao-1'` concurrently or sequentially -> DB still has 1 `PlaceCandidate` shared by both; `progress.completedMembers === 2`.
    - Member 1 updates `proposedPlace` to a custom place (`externalPlaceId: null`) -> `'kakao-1'` candidate stays because Member 2 still references it.
    - Member 1 then updates `proposedPlace: null` (`placeProposalSkipped: true`) -> Member 1's orphaned custom candidate is deleted from `place_candidate`!
    - Also test concurrent 2-member shared `externalPlaceId` `Promise.all` (`PUT` in parallel) creates exactly 1 `PlaceCandidate` and succeeds for both.
  - Status lock: update meeting to `VOTING` (and `CONFIRMED`) -> `PUT` returns `409 MEETING_INPUT_CLOSED`, `GET` still returns `200`.
  - Exact response shape check (no internal DB columns leaked) & Swagger `/api/docs-json` includes `get`/`put` on `/api/spaces/{roomId}/my-input`.
- [ ] **Step 2: Run full verification suite**
  - Run: `pnpm run format && pnpm run lint && files=$(git ls-files src test | grep -vE '^src/generated/|^src/db/|^src/infra/db/|^test/|\.repository(\.spec)?\.ts$' || true) && { [ -z "$files" ] || ! printf '%s\n' "$files" | xargs grep -nE 'generated/prisma|@prisma/|prisma\.service'; } && pnpm run typecheck && pnpm run build && pnpm test && pnpm run test:e2e`
  - Expected: Exit code 0, zero warnings/errors, all unit + E2E tests pass.
- [ ] **Step 3: Commit & run OpenQodex pre-push review**
  - Commit on `feature/SW2-131-my-input-apis` with `[SW2-131]` prefix, run `npx -y openqodex@0.16.0 review`, resolve any findings if reported, push and open PR to `main`.
