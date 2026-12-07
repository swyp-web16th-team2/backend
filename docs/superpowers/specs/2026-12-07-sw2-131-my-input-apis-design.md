# SW2-131 3순위 API (`GET / PUT /api/spaces/:roomId/my-input`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`REQ-001`)의 남은 핵심 단계인 **출발 위치 입력(`FEAT-014`)**, **오늘의 취향 3개 선택(`FEAT-015`)**, **가고 싶은 특정 장소 제안(`FEAT-007`/`SPEC-008`)**을 프론트엔드([Form.MyTaste.tsx](file:///Users/purplemac5/PJ/swyp/frontend/src/widgets/Form/Form.MyTaste.tsx), [Form.InvitationUser.tsx](file:///Users/purplemac5/PJ/swyp/frontend/src/widgets/Form/Form.InvitationUser.tsx))와 바로 연동할 수 있도록 저장·조회 API를 제공한다.
- 이미 마이그레이션된 `MeetingParticipantInput`, `PlaceCandidate` 모델과 `GET /api/me`의 `myInput` 완료 플래그를 그대로 활용한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - 인증된 스페이스 참여자가 현재 최신 모임의 내 입력(`startingPoint`, `tastes` 3개, 선택적 `proposedPlace` 0~1개)을 **단일 트랜잭션으로 저장/수정(`PUT`)**하고 **다시 조회(`GET`)**한다.
  - 같은 장소(`externalPlaceId`)를 여러 모임원이 제안해도 `PlaceCandidate`가 중복 생성되지 않게 처리한다.
  - 이전 직접 제안 장소를 다른 장소로 바꾸거나 건너뛰기(`null`)로 수정하면, 다른 모임원이 참조하지 않는 기존 `USER` 후보를 정리한다.
  - 응답에 현재 모임의 입력 완료 인원 수(`completedMembers`, `expectedMembers`)를 함께 제공한다.
- **비목표 (Non-Goals):**
  - 외부 장소 검색 프록시(`안 2`), 초대 링크 공유 완료(`FEAT-002`), 프로필 이미지 업로드(`FEAT-013`)는 후속 PR로 분리한다.
  - AI 추천 장소 생성 및 `COLLECTING -> VOTING` 상태 전환은 `REQ-002`(`FEAT-004`/`SPEC-004`) 범위이므로 여기서 상태를 전환하지 않는다.
- **피할 것 (Anti-Goals):**
  - `@Transactional()` 내부에서 DB 유니크 예외를 `try/catch`로 잡아 트랜잭션을 망가뜨리지 않는다([architecture.md](file:///Users/purplemac5/PJ/swyp/backend/docs/architecture.md#L58-L59) 준수).
  - 단계별 3개 엔드포인트를 중복 추가하지 않는다.

## 3. 검토한 방식과 선택 (Approaches)
- **방식 A (선택): 통합 저장·조회 (`GET / PUT /api/spaces/:roomId/my-input`)**
  - 현재 프론트 UI가 출발 위치 → 취향 3개 → 희망 장소 0~1개를 입력한 뒤 마지막 `저장하기` 시점에 한 번에 제출하므로 클라이언트 흐름과 1:1로 맞고, 부분 저장 상태 없이 원자적으로 저장·재수정된다.
  - 트레이드오프: 단계 이동 중 중간 이탈 시 서버에 출발지만 먼저 남지 않는다(추후 필요 시 `PATCH`로 확장 가능).
- **방식 B (미선택): 단계별 3개 엔드포인트 분리 (`PUT .../starting-point`, `.../taste`, `.../place-proposal`)**
  - 단계별 중간 복원에는 유리하지만 현재 프론트가 마지막 버튼에서 한 번에 제출하는 구조라 불필요한 다중 호출을 유발한다.

## 4. 결정 사항 및 API 계약

### 엔드포인트
1. **`GET /api/spaces/:roomId/my-input`**
   - 인증: `SessionAuthGuard` (`swyp_session`), `RateLimitGuard` (분당 60회)
   - 권한: `session.profile.spaceId !== roomId` → `403 FORBIDDEN` (`SPACE_ACCESS_DENIED`)
   - 응답 (`200 OK`): `spaceId`, `meetingId`, `meetingStatus`, `completed`(3단계 모두 완료 여부), `startingPoint`(null 또는 `{ name, address, latitude, longitude, completedAt }`), `tastes`(`string[]`), `tasteCompletedAt`, `proposedPlace`(null 또는 `{ candidateId, name, category, address, subwayLine, latitude, longitude, externalPlaceId }`), `placeProposalSkipped`, `placeProposalCompletedAt`, `progress` (`{ expectedMembers, completedMembers }`)
2. **`PUT /api/spaces/:roomId/my-input`**
   - 인증: `SessionAuthGuard` (`swyp_session`), `RateLimitGuard` (분당 20회)
   - 권한/상태 검증:
     - `session.profile.spaceId !== roomId` → `403 SPACE_ACCESS_DENIED`
     - 최신 모임 없음 → `404 MEETING_NOT_FOUND`
     - 최신 모임 상태 검증 (`meeting.status !== 'COLLECTING'`): `409 MEETING_INPUT_CLOSED` (이미 추천/투표가 시작되었거나 마감·종료된 모임에서는 후보지 변경을 막아 투표 무결성을 보장 — 기본 결정, 필요 시 조정 가능)
   - 요청 본문 (Zod):
     - `startingPoint`: `{ name: string(1..100), address: string(1..255), latitude: -90..90, longitude: -180..180 }`
     - `tastes`: [taste.ts](file:///Users/purplemac5/PJ/swyp/frontend/src/entities/space/data/taste.ts) 30종 중 중복 없는 정확히 3개 (`VALIDATION_ERROR`)
     - `proposedPlace?`: `{ name: string(1..100), address: string(1..255), category?: string | null, subwayLine?: string | null, latitude: -90..90, longitude: -180..180, externalPlaceId?: string | null } | null`
   - 트랜잭션 동작:
     - `SELECT id FROM "meeting" WHERE id = ...::uuid FOR UPDATE` (또는 `(meeting_id, profile_id)` 기준 직렬화)로 동일 사용자의 동시 `PUT` 경합 및 고아 후보 정리 경합을 방지한다.
     - `proposedPlace`가 있고 `externalPlaceId`가 있으면 `(meetingId, externalPlaceId)`로 기존 후보를 먼저 조회하고, 없으면 동일 모임의 `USER` 무ID(`externalPlaceId: null`) 후보 중 정규화된 `(name, address)`가 같은 후보를 찾아 재사용하며(기존 후보의 `externalPlaceId`는 `null`로 유지), 둘 다 없을 때만 `INSERT INTO "place_candidate" ... ON CONFLICT (meeting_id, external_place_id) DO NOTHING` 후 재조회해 `PlaceCandidate.id`를 연결한다.
     - `proposedPlace`의 `externalPlaceId`가 `null`이거나 생략된 경우에도 동일 모임의 `USER` 후보 중 정규화된 `(name, address)`(공백 제거·소문자·NFKC)가 같은 후보(무ID 후보 우선, 없으면 생성 시각·ID 오름차순 첫 후보)를 재사용한다. 서로 다른 `externalPlaceId` 간 일괄 병합은 수행하지 않는다. (`PR #43`에서 확장 반영)
     - `MeetingParticipantInput`을 `(meetingId, profileId)` 기준으로 upsert한다(`startingPointCompletedAt`, `tasteCompletedAt`, `placeProposalCompletedAt` 갱신, `placeProposalSkipped = proposedPlace == null`).
     - 기존 `previousCandidateId`가 있고 새 `proposedCandidateId`와 다르면 `source_type = 'USER'`이면서 다른 `MeetingParticipantInput`이 참조하지 않을 때만 삭제한다.
   - 응답 (`200 OK`): `GET /api/spaces/:roomId/my-input`과 동일한 `MyInputResponseDto` 반환.

## 5. 모듈 구성 (Builder에게 위임하는 구현 세부)
- 기존 `SpaceController`/`SpaceRepository` 비대화를 막기 위해 `SpaceModule` 내에 `SpaceMyInputController`, `SpaceMyInputService`, `SpaceMyInputRepository`, `dto/my-input.request.dto.ts`, `dto/my-input.response.dto.ts`, `space-taste.constants.ts`를 분리 구성한다.
- 기존 [architecture.md](file:///Users/purplemac5/PJ/swyp/backend/docs/architecture.md)의 계층 분리(Controller DTO 명시 매핑, Service `@Transactional()` + Prisma 미참조, Repository 전용 Prisma 접근)와 E2E 응답 모양 검증 규칙을 준수한다.
