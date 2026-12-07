# SW2-131 내 프로필 편집 및 모임 설정 (`FEAT-023`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`FEAT-023`) 구현으로, 모임 공간에 참여한 모든 모임원이 자신의 프로필 이름·사진을 수정하고, 모임장(`isHost`)이 모임 공간명·현재 모임명·모임 날짜를 수정할 수 있도록 API를 제공한다.
- 기존 `GET /api/me`, `GET /api/spaces/:roomId`, `POST /api/spaces`, `POST /api/uploads/profile-photo` 계약과 자연스럽게 이어지도록 부분 수정(`PATCH`) 엔드포인트를 구성한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - `PATCH /api/me`: 로그인한 모임원 본인의 `nickname`(2~8자 그래핌, 공간 내 타인 중복 불가 `409 NICKNAME_TAKEN`) 및 `photoUrl`(`http`/`https` URL 또는 `null` 삭제)을 부분 수정하고 최신 `MeResponseDto`를 반환한다.
  - `PATCH /api/spaces/:roomId`: 모임 공간의 모임장(`isHost === true`)만 모임 공간명(`spaceName`), 현재 모임명(`meetingName`), 현재 모임 날짜(`scheduledAt`)를 부분 수정할 수 있다.
  - 약속 지역 확정 후(`CONFIRMED`)를 포함한 진행 중 상태(`COLLECTING`, `VOTING`, `VOTE_CLOSED`, `CONFIRMED`)에서 모임 공간명·모임명·모임 날짜를 모두 수정할 수 있다.
  - 최신 모임이 종료 상태(`ENDED`)인 경우, 지난 모임 기록 보호를 위해 `meetingName` · `scheduledAt` 변경은 `409 MEETING_ALREADY_ENDED`로 차단하고 `spaceName` 단독 수정만 허용한다.
  - Swagger(`/api/docs`, `api-error-responses.decorator.ts` 규약)에 두 엔드포인트의 요청·응답·에러 스키마를 완전하게 문서화한다.
- **비목표 (Non-Goals):**
  - 모임장 권한 이관, 모임원 내보내기, 모임 공간 삭제, 새 모임 생성(`FEAT-018`) — 모두 P2 범위 제외.
  - 4자리 PIN 변경.
  - 모임명/날짜 변경 시 WebSocket 실시간 푸시(기획서 명세: 별도 알림 없이 변경 정보 표시).
- **피할 것 (Anti-Goals):**
  - 일반 모임원(`isHost === false`)이 `PATCH /api/spaces/:roomId`로 모임 설정을 변경하지 못한다(`403 HOST_ONLY_ACTION`).
  - 다른 모임 공간 세션으로 `PATCH /api/spaces/:roomId`를 호출할 수 없다(`403 SPACE_ACCESS_DENIED`).
  - 본인이 이미 사용 중인 닉네임을 그대로 다시 전송해 `photoUrl`만 바꾸는 경우 `NICKNAME_TAKEN`으로 거부하지 않는다.
  - 빈 요청 `{}`(변경 필드 없음)이나 빈 문자열(`""`)을 허용하지 않는다(`400 VALIDATION_ERROR`).
  - 동시 닉네임 변경 경합에서 Postgres 유니크 제약(`P2002`)이 `500`으로 새지 않고 `409 NICKNAME_TAKEN`으로 변환한다.

## 3. 검토한 방식과 선택 (Approaches)

### 3-1. 엔드포인트 분리 vs 통합
- **리소스·권한별 2개 분리 (`PATCH /api/me` + `PATCH /api/spaces/:roomId`) (선택):**
  - 모임원 전원 권한의 본인 프로필 수정은 `GET /api/me`와 짝을 이루는 `PATCH /api/me`로 두고, 모임장 전용 모임 설정 수정은 `GET /api/spaces/:roomId`와 짝을 이루는 `PATCH /api/spaces/:roomId`로 둔다. 권한 모델과 Swagger 스키마가 깔끔하게 분리된다.
- **`PATCH /api/me` 단일 통합 또는 `/api/spaces/:roomId/profiles/me` 중첩 (미선택):**
  - 단일 엔드포인트는 일반 모임원/모임장 필드 검증과 권한 경계가 섞이고, 중첩 경로는 `GET /api/me`와 짝이 어색하며 URL만 길어진다.

### 3-2. 이름 변경(`spaceName` vs `meetingName`) 및 `ENDED` 상태 정책
- **분리 필드 `{ spaceName?, meetingName?, scheduledAt? }` 선택 (사용자 확정 1안):**
  - Notion 명세대로 모임 공간명(`Space.name`)과 현재 모임명(`Meeting.name`)을 각각 독립 필드로 받는다(최소 1개 필드 필수).
- **`ENDED` 상태에서는 `Space.name`만 수정 허용 (사용자 확정 1안):**
  - `ENDED` 회차의 `meetingName` · `scheduledAt` 변경은 `409 MEETING_ALREADY_ENDED`로 거부해 지난 모임 히스토리 무결성을 지킨다.

## 4. 상세 API 계약 및 모듈 배치

### 4-1. `PATCH /api/me` (`AuthModule`)
- **가드·제한:** `SessionAuthGuard`, `RateLimitGuard` (`me-profile-patch`, IP당 분당 20회)
- **요청 바디 (`updateMeProfileRequestSchema`):**
  - `nickname`: `nicknameSchema.optional()` (trim 후 그래핌 2~8자)
  - `photoUrl`: `photoUrlSchema` (`http`/`https` URL, `null` 시 제거, `undefined` 시 유지)
  - 객체 `.refine`: `nickname !== undefined || photoUrl !== undefined`
- **처리 (`MeProfileService` → `MeProfileRepository`):**
  - `@Transactional()` 안에서 `Profile` 행을 `spaceId`와 함께 조회·잠금(또는 P2002 예외 처리) 후 `nickname !== undefined`이면 `where: { spaceId, nickname, id: { not: profileId } }` 중복 검사(`409 NICKNAME_TAKEN`), 이어서 전달된 필드만 `profile.update` 실행(Prisma `P2002` 발생 시에도 `409 NICKNAME_TAKEN` 매핑).
  - 동일 `id` 프로필이 없으면 `401 UNAUTHENTICATED`.
- **응답 (`200 OK`, `MeResponseDto`):**
  - 갱신된 `profile`(`nickname`, `photoUrl` 반영), `space`, `meeting`을 `GET /api/me`와 동일한 `MeResponseDto` 구조로 반환한다(explicit field mapping).

### 4-2. `PATCH /api/spaces/:roomId` (`SpaceModule`)
- **가드·제한:** `SessionAuthGuard`, `RateLimitGuard` (`space-settings-patch`, IP당 분당 20회)
- **경로 파라미터:** `roomId` (`roomIdParamSchema`, UUID)
- **권한 검사:**
  - `assertSpaceMembership(session, roomId)` → `403 SPACE_ACCESS_DENIED`
  - `!session.profile.isHost` → `403 HOST_ONLY_ACTION` (`모임장만 모임 설정을 변경할 수 있습니다.`)
  - 트랜잭션 내부에서도 DB의 `space.ownerProfileId === command.profileId`를 재확인해 세션 직전 변경 경합 시에도 `403 HOST_ONLY_ACTION` 보장.
- **요청 바디 (`updateSpaceSettingsRequestSchema`):**
  - `spaceName`: `spaceNameSchema.optional()` (trim 후 그래핌 2~8자)
  - `meetingName`: `spaceNameSchema.optional()` (trim 후 그래핌 2~8자)
  - `scheduledAt`: `z.iso.datetime({ offset: true, error: '올바른 약속 일시(ISO 8601)를 입력해 주세요.' }).optional()`
  - 객체 `.refine`: 세 필드 중 최소 1개 존재 필수 (`400 VALIDATION_ERROR`)
- **처리 (`SpaceSettingsService` → `SpaceSettingsRepository`):**
  - `@Transactional()` 내 `SELECT id FROM "space" WHERE id = ... FOR UPDATE`로 잠금 후 `space` + 최신 `meeting`(`orderBy: { createdAt: 'desc' }, take: 1`) 조회.
  - `space` 없음 → `404 SPACE_NOT_FOUND`.
  - `space.ownerProfileId !== command.profileId` → `403 HOST_ONLY_ACTION`.
  - `meetingName !== undefined || scheduledAt !== undefined`인 경우:
    - 최신 `meeting` 없음 → `404 MEETING_NOT_FOUND`.
    - `meeting.status === 'ENDED'` → `409 MEETING_ALREADY_ENDED`.
  - 전달된 필드만 `space.update` / `meeting.update` 수행 후 최신 상태 반환.
- **응답 (`200 OK`, `SpaceSettingsResponseDto`):**
  - `spaceId`: string (`uuid`)
  - `spaceName`: string
  - `meeting`: `SpaceMeetingSummaryDto | null` (`id`, `name`, `scheduledAt`, `expectedMembers`, `currentMembers`, `status`)

### 4-3. 파일 배치 (`docs/architecture.md` 준수)
- `AuthModule`:
  - `src/modules/auth/dto/update-me.request.dto.ts`
  - `src/modules/auth/me-profile.entity.ts`
  - `src/modules/auth/me-profile.repository.ts` + `.spec.ts` (필요 시 서비스 unit test + e2e로 Repository 검증)
  - `src/modules/auth/me-profile.service.ts` + `.spec.ts`
  - 수정: `src/modules/auth/me.controller.ts` (+ `.spec.ts`), `src/modules/auth/auth.module.ts`
- `SpaceModule`:
  - `src/modules/space/dto/update-space-settings.request.dto.ts`
  - `src/modules/space/dto/space-settings.response.dto.ts`
  - `src/modules/space/space-settings.entity.ts`
  - `src/modules/space/space-settings.repository.ts`
  - `src/modules/space/space-settings.service.ts` + `.spec.ts`
  - `src/modules/space/space-settings.controller.ts` + `.spec.ts`
  - 수정: `src/modules/space/space.module.ts`
- E2E 테스트: `test/profile-space-settings.e2e-spec.ts`

## 5. 빌더에게 남기는 구현 판단 범위
- `SpaceValidation` (`nicknameSchema`, `photoUrlSchema`, `spaceNameSchema`, `roomIdParamSchema`)은 기존 `space-validation.ts`를 그대로 재사용한다. (단, 순환 모듈 의존이 생기지 않도록 DTO 검증 스키마 import만 사용하며 서비스·모듈 순환을 만들지 않는다.)
- `SpaceSettingsResponseDto`의 `meeting` 필드는 기존 `SpaceMeetingSummaryDto`를 재사용하고, 응답 생성 시 `{ ... }` spread 대신 필드를 직접 매핑한다.
- E2E 테스트에서 `401`/`400`/`403`/`404`/`409` 및 `PATCH /api/me` → `GET /api/me` / `GET /api/spaces/:roomId/profiles` 정합성, `CONFIRMED` 수정 허용 및 `ENDED` 모임 정보 `409` 차단·`spaceName` 단독 수정 허용, Swagger `/api/docs-json` 경로 등록을 검증한다.
