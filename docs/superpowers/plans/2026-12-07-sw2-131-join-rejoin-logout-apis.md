# SW2-131 2순위 API (`GET/POST /api/spaces/:roomId/profiles`, `POST /api/spaces/:roomId/session`, `DELETE /api/session`) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 모임 공간 프로필 목록 조회, 초대 링크 신규 모임원 참가, 기존 모임원 PIN 재입장, 세션 로그아웃 API 4종을 구현하고 테스트한다.

**Architecture:** `AuthModule`에 `PinAttemptLimiter`(Redis 원자적 Lua + 포화 시 활성 잠금 보호형 인메모리 폴백)와 `SessionController`(`DELETE /api/session`)를 추가한다. `SpaceModule`은 공유 Zod 스키마를 재사용하고, `SpaceRepository`에서 `SELECT ... FOR UPDATE` 행 잠금으로 동시 참가 정원(8명)·닉네임 유일성을 보장하며, `scrypt` 해싱·검증은 반드시 `@Transactional()` 밖에서 수행한다.

**Tech Stack:** NestJS 12, TypeScript, Prisma 7 (`@nestjs-cls/transactional`), Zod 4, `@nestjs/swagger`, Redis (`ioredis`), Vitest, Supertest.

**Spec:** Notion `SWYP 웹 16기 2팀 / 기능 명세_2팀` (`FEAT-003`, `SPEC-003`, `FEAT-013`), Figma `1-2`·`1-2-1`, `backend/docs/auth.md`, 옵션 B(`COLLECTING`·`VOTING`까지 신규 참가 허용, `VOTE_CLOSED`·`CONFIRMED`·`ENDED` 차단).

## Global Constraints

- `Controller → Service → Repository → PrismaService(TransactionHost)` 계층 준수.
- `generated/prisma`, `@prisma/`, `prisma.service` 문자열은 `*.repository.ts`, `*.repository.spec.ts`, `src/db/**`, `test/**` 밖(주석 포함)에 절대 등장하지 않는다.
- 응답 DTO는 `{ ...entity }` 스프레드 금지, 모든 필드를 1개씩 명시 매핑하고 `pinHash`·`tokenHash`·`ownerProfileId`는 절대 반환하지 않는다.
- 신규 모임원 참가(`POST /api/spaces/:roomId/profiles`)는 최신 모임 상태가 `COLLECTING` 또는 `VOTING`일 때만 허용하며(`VOTE_CLOSED`·`CONFIRMED`·`ENDED`면 `409 MEETING_JOIN_CLOSED`), 정원 8명(`MAX_SPACE_MEMBERS`) 초과 시 `409 SPACE_FULL`, 닉네임 중복 시 `409 NICKNAME_TAKEN`을 반환한다.
- 기존 모임원 재입장(`POST /api/spaces/:roomId/session`)은 정원·모임 상태와 무관하게 허용하며, `(roomId, profileId)` 기준 연속 5회 PIN 실패 시 60초 잠금(`429 PIN_ATTEMPTS_EXCEEDED`, `Retry-After` 헤더 포함)을 적용한다.
- `hashPin`·`verifyPin`(`scrypt`)은 `@Transactional()` 트랜잭션 밖에서 실행한다.

## Review Focus

- 동시 `POST /api/spaces/:roomId/profiles` 요청이 8번째/9번째 자리에서 경합해도 `SELECT ... FOR UPDATE` 행 잠금으로 8명을 절대 넘지 않아야 한다.
- `POST /api/spaces/:roomId/profiles`에서 `VOTE_CLOSED`/`CONFIRMED`/`ENDED` 상태일 때 `409 MEETING_JOIN_CLOSED`를 반환하고, `VOTING` 상태에서는 8명 미만이면 정상 참가돼야 한다.
- `POST /api/spaces/:roomId/session`에서 5회 연속 잘못된 PIN 입력 후 6회차 시도에서 `429 PIN_ATTEMPTS_EXCEEDED`와 `Retry-After` 헤더를 반환하고, 올바른 PIN 로그인 성공 시 실패 카운터가 초기화돼야 한다.
- `POST /api/spaces/:roomId/session`에서 존재하지 않는 `profileId`와 틀린 PIN을 같은 `401 INVALID_PIN` 메시지로 응답해 프로필 존재 여부를 노출하지 않아야 한다.
- `DELETE /api/session`은 유효 세션이 있으면 DB 세션을 삭제하고 쿠키를 만료시키며, 쿠키가 없거나 이미 만료된 경우에도 멱등하게 `204` + 쿠키 삭제 헤더를 반환해야 한다.

---

### Task 1: `PinAttemptLimiter` · `SessionService` 폐기 · `DELETE /api/session` (`AuthModule`)

**Files:**
- Create: `src/modules/auth/pin-attempt.limiter.ts`
- Create: `src/modules/auth/session.controller.ts`
- Modify: `src/modules/auth/session.repository.ts`
- Modify: `src/modules/auth/session.service.ts`
- Modify: `src/modules/auth/auth.module.ts`
- Test: `src/modules/auth/pin-attempt.limiter.spec.ts`
- Test: `src/modules/auth/session.controller.spec.ts`
- Modify: `src/modules/auth/session.service.spec.ts`

- [ ] **Step 1:** `pin-attempt.limiter.spec.ts`, `session.controller.spec.ts`, `session.service.spec.ts`에 실패 테스트 작성 (5회 실패 잠금·성공 초기화·Redis 폴백·세션 폐기·로그아웃 쿠키 삭제)
- [ ] **Step 2:** `pnpm test src/modules/auth/` 실행해 Red 확인
- [ ] **Step 3:** `PinAttemptLimiter`, `SessionRepository.deleteByTokenHash`, `SessionService.revokeByRawToken`, `SessionController` 구현 및 `AuthModule` 등록/내보내기
- [ ] **Step 4:** `pnpm test src/modules/auth/` 및 `pnpm run lint && pnpm run typecheck` 실행해 Green 확인
- [ ] **Step 5:** `[SW2-131]` 커밋

### Task 2: 공유 DTO 스키마 정리 및 `GET/POST /api/spaces/:roomId/profiles`, `POST /api/spaces/:roomId/session` (`SpaceModule`)

**Files:**
- Create: `src/modules/space/dto/space-validation.ts`
- Create: `src/modules/space/dto/join-space.request.dto.ts`
- Modify: `src/modules/space/dto/create-space.request.dto.ts`
- Modify: `src/modules/space/dto/space.response.dto.ts`
- Modify: `src/modules/space/space.entity.ts`
- Modify: `src/modules/space/space.repository.ts`
- Modify: `src/modules/space/space.service.ts`
- Modify: `src/modules/space/space.controller.ts`
- Test: `src/modules/space/space.service.spec.ts`
- Test: `src/modules/space/space.controller.spec.ts`

- [ ] **Step 1:** `space.service.spec.ts`, `space.controller.spec.ts`에 실패 테스트 작성 (프로필 목록 DTO 매핑, `COLLECTING`/`VOTING` 참가 허용, `VOTE_CLOSED`/`CONFIRMED`/`ENDED` 차단 `409`, 정원 초과 `409`, 닉네임 중복 `409`, PIN 재입장·잠금·성공 쿠키 발급)
- [ ] **Step 2:** `pnpm test src/modules/space/` 실행해 Red 확인
- [ ] **Step 3:** 공유 스키마·요청/응답 DTO·`SpaceRepository`(`findProfilesBySpaceId`, `lockSpaceAndJoinMember`, `findMemberForLogin` + `FOR UPDATE`)·`SpaceService`·`SpaceController` 구현
- [ ] **Step 4:** `pnpm test src/modules/space/` 및 `pnpm run lint && pnpm run typecheck` 실행해 Green 확인
- [ ] **Step 5:** `[SW2-131]` 커밋

### Task 3: E2E 통합 테스트(동시 참가 경합·PIN 잠금·세션 전환·로그아웃) 및 전체 검증

**Files:**
- Modify: `test/space-session.e2e-spec.ts`

- [ ] **Step 1:** `test/space-session.e2e-spec.ts`에 2순위 E2E 테스트 추가:
  - `GET /api/spaces/:roomId/profiles` 목록 조회 (`pinHash` 비노출)
  - `POST /api/spaces/:roomId/profiles` 신규 참가 + `VOTING` 중 참가 허용 + `CONFIRMED` 차단 `409` + 8명 정원 초과 `409` + 닉네임 중복 `409` + 동시 요청 시 8명 초과 방지
  - `POST /api/spaces/:roomId/session` 8명 만석 상태 재입장 성공 + 5회 실패 후 `429 PIN_ATTEMPTS_EXCEEDED` 잠금 + 기존 세션 교체 검증
  - `DELETE /api/session` 로그아웃 후 `GET /api/me` `401` + 쿠키 삭제 + 멱등성
  - Swagger `/api/docs-json` 경로 등록 확인
- [ ] **Step 2:** `pnpm run format && pnpm run lint && <CI Prisma grep check> && pnpm run typecheck && pnpm run build && pnpm test && pnpm run test:e2e` 실행해 전체 통과 확인
- [ ] **Step 3:** 커밋 후 `npx -y openqodex@0.16.0 review` 실행 (No finding까지 반복) 후 푸시 및 PR 생성
