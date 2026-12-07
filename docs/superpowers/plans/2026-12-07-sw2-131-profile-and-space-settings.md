# SW2-131 내 프로필 편집 및 모임 설정 (`FEAT-023`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `PATCH /api/me`(모임원 본인 프로필 편집)와 `PATCH /api/spaces/:roomId`(모임장 전용 모임 공간명·모임명·날짜 수정)를 구현한다.

**Architecture:** `AuthModule` 내에 `MeProfileService` / `MeProfileRepository`를 추가해 `MeController`에서 `PATCH /api/me`를 처리한다(모듈 순환 참조 방지). `SpaceModule` 내에 `SpaceSettingsController` / `SpaceSettingsService` / `SpaceSettingsRepository`를 추가해 `PATCH /api/spaces/:roomId`를 처리한다. 두 경로 모두 `@Transactional()`, Row-level `FOR UPDATE` 잠금, Zod + `api-error-responses.decorator.ts` Swagger 규약을 따른다.

**Tech Stack:** NestJS 12, Prisma (`TransactionHost`), Zod 4, `@nestjs/swagger` (`api-error-responses.decorator.ts`), Vitest, Supertest

**Spec:** `docs/superpowers/specs/2026-12-07-sw2-131-profile-and-space-settings-design.md`

## Global Constraints

- `CONTRIBUTING.md`: 커밋·PR 제목 `[SW2-131]` 형식, `labyrinth30` 계정 PR.
- `docs/architecture.md`: Repository 밖 Prisma 문자열 참조 금지, 응답 DTO는 `{ ...entity }` spread 대신 필드 1:1 명시 매핑.
- 기존 `swyp_session` + `RateLimitGuard` + Swagger `api-error-responses.decorator.ts` 규약 일관 유지.

## Review Focus

- `PATCH /api/me`에서 빈 객체 `{}`나 `photoUrl: ""`가 `400 VALIDATION_ERROR`로 거부되고, `photoUrl: null` 시 기존 이미지가 정상 삭제되는지.
- `PATCH /api/me`에서 본인 현재 닉네임을 그대로 보내며 사진만 바꿀 때는 성공하고, 타인 닉네임과 겹칠 때는 동시 요청 포함 `409 NICKNAME_TAKEN`이 반환되는지.
- `PATCH /api/spaces/:roomId`에서 일반 모임원이 `403 HOST_ONLY_ACTION`으로 차단되고, 다른 공간 세션은 `403 SPACE_ACCESS_DENIED`로 차단되는지.
- `PATCH /api/spaces/:roomId`에서 `CONFIRMED` 상태일 때 `spaceName`, `meetingName`, `scheduledAt` 모두 정상 수정되는지.
- `PATCH /api/spaces/:roomId`에서 `ENDED` 상태일 때 `meetingName`/`scheduledAt` 수정은 `409 MEETING_ALREADY_ENDED`로 거부되고, `spaceName` 단독 수정은 허용되는지.

---

### Task 1: `PATCH /api/me` 구현 (`AuthModule`)

**Files:**
- Create:
  - `src/modules/auth/me-profile.entity.ts`
  - `src/modules/auth/dto/update-me.request.dto.ts`
  - `src/modules/auth/me-profile.repository.ts`
  - `src/modules/auth/me-profile.service.ts`
  - `src/modules/auth/me-profile.service.spec.ts`
- Modify:
  - `src/modules/auth/me.controller.ts`
  - `src/modules/auth/me.controller.spec.ts`
  - `src/modules/auth/auth.module.ts`

- [ ] **Step 1:** `me-profile.service.spec.ts` 및 `me.controller.spec.ts` 실패 테스트 작성 (`pnpm test src/modules/auth/` 실패 확인)
- [ ] **Step 2:** entity, DTO, repository, service, controller, `AuthModule` 구현
- [ ] **Step 3:** `pnpm test src/modules/auth/ && pnpm run lint && pnpm run typecheck` 통과 확인

### Task 2: `PATCH /api/spaces/:roomId` 구현 (`SpaceModule`)

**Files:**
- Create:
  - `src/modules/space/space-settings.entity.ts`
  - `src/modules/space/dto/update-space-settings.request.dto.ts`
  - `src/modules/space/dto/space-settings.response.dto.ts`
  - `src/modules/space/space-settings.repository.ts`
  - `src/modules/space/space-settings.service.ts`
  - `src/modules/space/space-settings.service.spec.ts`
  - `src/modules/space/space-settings.controller.ts`
  - `src/modules/space/space-settings.controller.spec.ts`
- Modify:
  - `src/modules/space/space.module.ts`

- [ ] **Step 1:** `space-settings.service.spec.ts` 및 `space-settings.controller.spec.ts` 실패 테스트 작성
- [ ] **Step 2:** entity, DTO, repository, service, controller, `SpaceModule` 구현
- [ ] **Step 3:** `pnpm test src/modules/space/ && pnpm run lint && pnpm run typecheck` 통과 확인

### Task 3: E2E 테스트 및 전체 검증·OpenQodex·PR

**Files:**
- Create: `test/profile-space-settings.e2e-spec.ts`

- [ ] **Step 1:** `test/profile-space-settings.e2e-spec.ts` 작성 (`401`/`400`/`403`/`404`/`409`, `PATCH /api/me` 닉네임·사진 변경·삭제·중복·동시성, `PATCH /api/spaces/:roomId` 방장/멤버/타공간/`CONFIRMED`/`ENDED` 분기, Swagger `/api/docs-json` 확인)
- [ ] **Step 2:** 전체 검증(`format`, `lint`, Prisma 가드, `typecheck`, `build`, `pnpm test`, `pnpm run test:e2e`) 통과 확인
- [ ] **Step 3:** 커밋 → OpenQodex 리뷰 → PR 생성(`labyrinth30`) → CI 체크 확인
