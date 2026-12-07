# SW2-131 초대 공유 기록 API (`POST /api/spaces/:roomId/share`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`FEAT-002` · `SPEC-002`)의 1단계 작업으로, 모임장 또는 모임원이 초대 링크(URL 복사·카카오톡 공유)를 공유했을 때 **모임장 최초 공유 시각(`Meeting.sharedAt`)을 1회 기록**하고 **48시간 자동 투표 기준 시각(`votingAutoStartAt`)** 을 계산·반환하는 REST API 및 재사용 가능한 서비스 계층을 구현한다.
- 추후 카카오 디벨로퍼스 초대 수락 후 2단계(`POST /api/webhooks/kakao-share` + Socket.IO)를 붙일 때 동일한 `SpaceShareService.recordShare`를 그대로 재사용한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - `POST /api/spaces/:roomId/share`로 인증된 스페이스 멤버의 초대 공유 이벤트를 멱등하게 처리한다.
  - `COLLECTING` 상태 모임에서 **모임장(`isHost`)** 이 최초 호출한 경우에만 `Meeting.sharedAt`을 원자적으로 1회 기록한다(동시 재호출 시에도 기존 값 유지).
  - 일반 모임원 재공유 또는 `VOTING` 상태에서의 재공유는 `sharedAt`을 덮어쓰지 않고 기존 상태를 반환한다.
- **비목표 (Non-Goals):**
  - 48시간 경과 시 실제 `COLLECTING → VOTING` 상태 전환 및 AI 추천 생성(`REQ-002` 담당 영역).
  - 카카오 공유 웹훅(`POST /api/webhooks/kakao-share`) 및 Socket.IO 게이트웨이 (2단계에서 추가).
  - 기존 `GET /api/spaces/:roomId`, `GET /api/me` 응답 스키마 변경.
- **피할 것 (Anti-Goals):**
  - 일반 모임원이 공유했다고 해서 `sharedAt`을 찍거나 모임장의 기존 `sharedAt`을 덮어쓰지 않는다.
  - 이미 투표가 마감/확정/종료된(`VOTE_CLOSED`, `CONFIRMED`, `ENDED`) 모임의 초대 공유를 허용하지 않는다(`409 MEETING_SHARE_CLOSED`).

## 3. 검토한 방식과 선택 (Approaches)
- **1단계 REST API + 공용 `SpaceShareService` (선택):**
  - 먼저 `POST /api/spaces/:roomId/share`로 URL 복사 및 선행 연동을 열고, 서비스 계층(`recordShare`)을 웹훅과 무관하게 설계해 2단계 웹훅·Socket.IO를 중복 없이 위에 얹는다.
- **방식 B 일괄 대기 (미선택):** 카카오 웹훅 어드민 키·프론트 싱크가 올 때까지 작업을 멈추게 되어 현재 단계가 지연된다.

## 4. 결정 사항 및 API 계약

### 엔드포인트: `POST /api/spaces/:roomId/share`
- **인증·가드:** `SessionAuthGuard` (`swyp_session`), `RateLimitGuard` (`space-share`, IP당 분당 20회)
- **권한·검증:**
  - `roomId`: UUID (`400 VALIDATION_ERROR`)
  - `session.profile.spaceId !== roomId` → `403 FORBIDDEN` (`SPACE_ACCESS_DENIED`)
  - 최신 모임 없음 → `404 NOT_FOUND` (`MEETING_NOT_FOUND`)
  - 최신 모임 상태가 `VOTE_CLOSED` · `CONFIRMED` · `ENDED` → `409 CONFLICT` (`MEETING_SHARE_CLOSED`) (`COLLECTING`, `VOTING`만 허용)
- **원자적 `sharedAt` 기록 (`SpaceShareRepository`):**
  - `isHost === true`이고 `meeting.status === 'COLLECTING'`이며 `meeting.sharedAt === null`일 때만 `updateMany({ where: { id: meeting.id, status: 'COLLECTING', sharedAt: null }, data: { sharedAt: now } })` 실행 후 최신 행 재조회.
  - 동시 `Promise.all` 호출에서도 최초 1건만 `sharedAt`을 쓰고 나머지는 같은 값을 반환한다.
- **응답 (`200 OK`, `SpaceShareResponseDto`):**
  - `spaceId`: string (`uuid`)
  - `meetingId`: string (`uuid`)
  - `sharedAt`: string | null (`ISO 8601 date-time`)
  - `votingAutoStartAt`: string | null (`sharedAt`이 있으면 `sharedAt + 48시간`, 없으면 `null`)

## 5. 모듈 구성
- `SpaceModule` 내에 `SpaceShareController`, `SpaceShareService`, `SpaceShareRepository`, `space-share.entity.ts`, `dto/share-space.response.dto.ts`를 추가하고 [architecture.md](file:///Users/purplemac5/PJ/swyp/backend/docs/architecture.md) 계층 및 테스트 규칙을 따른다.
