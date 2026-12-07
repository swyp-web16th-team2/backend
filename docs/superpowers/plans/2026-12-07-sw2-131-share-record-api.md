# SW2-131 초대 공유 기록 API (`POST /api/spaces/:roomId/share`) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모임 공간 멤버가 초대 링크를 공유했을 때 모임장 최초 공유 시각(`Meeting.sharedAt`)을 원자적으로 1회 기록하고 48시간 자동 투표 시작 예정 시각(`votingAutoStartAt`)을 반환하는 `POST /api/spaces/:roomId/share` API를 구현한다.

**Architecture:** `SpaceModule` 내에 `SpaceShareController`, `SpaceShareService`, `SpaceShareRepository`, `space-share.entity.ts`, `dto/share-space.response.dto.ts`를 분리한다. `SessionAuthGuard` + `assertSpaceMembership`으로 스페이스 멤버십을 검증하고, `SpaceShareRepository.recordMeetingShare`에서 `updateMany({ where: { id, status: 'COLLECTING', sharedAt: null } })` 조건부 업데이트 + 재조회로 동시 호출에도 최초 `sharedAt`이 덮어써지지 않게 보장한다.

**Tech Stack:** NestJS 12, TypeScript, Prisma 7 (`TransactionHost`), Zod 4, `@nestjs/swagger`, Vitest, Supertest.

**Spec:** [2026-12-07-sw2-131-share-record-api-design.md](file:///Users/purplemac5/PJ/swyp/backend/docs/superpowers/specs/2026-12-07-sw2-131-share-record-api-design.md)

## Global Constraints

- `Controller → Service → Repository → PrismaService(TransactionHost)` 계층 준수.
- `generated/prisma`, `@prisma/`, `prisma.service` 문자열은 `*.repository.ts`, `*.repository.spec.ts`, `src/db/**`, `test/**` 밖(주석 포함)에 절대 등장하지 않는다.
- 응답 DTO는 `{ ...entity }` 스프레드 금지, `{ spaceId, meetingId, sharedAt, votingAutoStartAt }` 4개 필드만 명시 매핑한다.
- 모임장(`isHost === true`)이 `COLLECTING` 상태에서 처음 공유할 때만 `Meeting.sharedAt`을 기록하며, 일반 모임원 공유나 재공유 시 기존 `sharedAt`을 변경하지 않는다.
- `VOTE_CLOSED`, `CONFIRMED`, `ENDED` 상태에서는 `409 MEETING_SHARE_CLOSED`를 반환한다.

## Review Focus

- 모임장 최초 공유 시 `sharedAt`이 기록되고 `votingAutoStartAt`이 정확히 `sharedAt + 48시간`이어야 하며, 동시(`Promise.all`) 또는 반복 호출에도 최초 `sharedAt`이 바뀌지 않아야 한다.
- 모임장이 공유하기 전에 일반 모임원이 먼저 공유하더라도 `sharedAt`은 `null`로 유지되어야 하고, 이후 모임장이 공유할 때 비로소 `sharedAt`이 기록되어야 한다.
- `VOTING` 상태에서는 공유(`200 OK`)가 허용되되 `sharedAt`이 새로 채워지거나 덮어써지지 않아야 한다.
- `VOTE_CLOSED`, `CONFIRMED`, `ENDED` 상태에서는 `409 MEETING_SHARE_CLOSED`가 반환되고 `sharedAt`이 변경되지 않아야 한다.
- 타 스페이스 세션(`403 SPACE_ACCESS_DENIED`), 미인증(`401`), 잘못된 `roomId`(`400`)가 정확히 거부되어야 한다.

---

### Task 1: 공유 엔티티 · DTO · Repository · Service · Controller (`SpaceModule`)

**Files:**
- Create: `src/modules/space/space-share.entity.ts`
- Create: `src/modules/space/dto/share-space.response.dto.ts`
- Create: `src/modules/space/space-share.repository.ts`
- Create: `src/modules/space/space-share.service.ts`
- Create: `src/modules/space/space-share.controller.ts`
- Modify: `src/modules/space/space.module.ts`
- Test: `src/modules/space/space-share.service.spec.ts`
- Test: `src/modules/space/space-share.controller.spec.ts`

**Interfaces:**
- Consumes: `assertSpaceMembership`, `roomIdParamSchema`, `SessionAuthGuard`, `CurrentSession`, `RateLimitGuard`, `AuthenticatedSession`
- Produces:
  - `AUTO_VOTING_DELAY_MS = 48 * 60 * 60 * 1000`, `RecordSpaceShareCommand`, `SpaceShareResult` in `space-share.entity.ts`
  - `computeVotingAutoStartAt(sharedAt: Date | null): Date | null` in `space-share.entity.ts`
  - `SpaceShareResponseDto` in `dto/share-space.response.dto.ts`
  - `SpaceShareRepository.recordMeetingShare(command: RecordSpaceShareCommand): Promise<SpaceShareResult | null>`
  - `SpaceShareService.recordShare(command: RecordSpaceShareCommand): Promise<SpaceShareResult>`
  - `SpaceShareController.shareSpace(roomId, session): Promise<SpaceShareResponseDto>`

- [ ] **Step 1: Write failing unit tests in `space-share.service.spec.ts` and `space-share.controller.spec.ts`**
  - `space-share.service.spec.ts`: `computeVotingAutoStartAt` returns `null` for `null` and `+48h` for a Date; `recordShare` returns repository result or throws `404 MEETING_NOT_FOUND` on `null`.
  - `space-share.controller.spec.ts`: rejects cross-space session (`403 SPACE_ACCESS_DENIED`), passes `{ spaceId, isHost: session.profile.isHost }`, maps nullable ISO strings explicitly (`sharedAt: null` & non-null) without leaking extra fields.
- [ ] **Step 2: Run unit tests to verify Red**
  - Run: `pnpm test src/modules/space/space-share`
  - Expected: FAIL.
- [ ] **Step 3: Implement entity, DTO, repository, service, controller, and register in `SpaceModule`**
  - `SpaceShareRepository.recordMeetingShare`: loads latest meeting (`id, status, sharedAt`), throws `409 MEETING_SHARE_CLOSED` when status is not `'COLLECTING'` or `'VOTING'`, runs `updateMany({ where: { id, status: 'COLLECTING', sharedAt: null }, data: { sharedAt: new Date() } })` only when `isHost && status === 'COLLECTING' && sharedAt === null`, re-fetches `sharedAt`, computes `votingAutoStartAt` via `computeVotingAutoStartAt`.
  - `SpaceShareController`: `@ApiTags('Space')`, `@Controller('spaces/:roomId/share')`, `@Post()`, `@HttpCode(HttpStatus.OK)`, `@UseGuards(SessionAuthGuard, RateLimitGuard)` (`20/min`), `@ApiCookieAuth('swyp_session')`, full Swagger decorators (`200`, `400`, `401`, `403`, `404`, `409`, `429`).
- [ ] **Step 4: Run unit tests and static checks to verify Green**
  - Run: `pnpm test src/modules/space/ && pnpm run lint && pnpm run typecheck`
  - Expected: PASS.

---

### Task 2: E2E 통합 테스트 (`test/space-share.e2e-spec.ts`), 전체 검증 및 OpenQodex 리뷰

**Files:**
- Create: `test/space-share.e2e-spec.ts`

- [ ] **Step 1: Add E2E suite in `test/space-share.e2e-spec.ts`**
  - Auth/validation: `401`, `400 VALIDATION_ERROR`, `403 SPACE_ACCESS_DENIED`.
  - Host vs Member + Concurrency + Idempotency:
    - Member shares before host -> `200 { sharedAt: null, votingAutoStartAt: null }`.
    - Host shares concurrently (`Promise.all` x 3) -> all `200` returning the exact same non-null `sharedAt` and `votingAutoStartAt === sharedAt + 48h`, persisted in DB `Meeting.sharedAt`.
    - Member re-shares after host -> `200` with identical `sharedAt` / `votingAutoStartAt`.
  - Meeting statuses: `VOTING` (without `sharedAt`) returns `200 { sharedAt: null, votingAutoStartAt: null }`; `VOTE_CLOSED`, `CONFIRMED`, `ENDED` return `409 MEETING_SHARE_CLOSED`.
  - Swagger `/api/docs-json` includes `post` on `/api/spaces/{roomId}/share`.
- [ ] **Step 2: Run full verification suite**
  - Run: `pnpm run format && pnpm run lint && files=$(git ls-files src test | grep -vE '^src/generated/|^src/db/|^src/infra/db/|^test/|\.repository(\.spec)?\.ts$' || true) && { [ -z "$files" ] || ! printf '%s\n' "$files" | xargs grep -nE 'generated/prisma|@prisma/|prisma\.service'; } && pnpm run typecheck && pnpm run build && pnpm test && pnpm run test:e2e`
  - Expected: Exit code 0, all unit & E2E tests pass.
- [ ] **Step 3: Commit, run OpenQodex review, push, and open PR to `main`**
