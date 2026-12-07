# SW2-131 `REQ-006` 히스토리 조회 API (`GET /api/spaces/:roomId/history`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`REQ-006`, `FEAT-022`) 요구사항과 Figma `6. 히스토리 (완료)` / `6. 기타 (완료)` 시안에 맞춰, 모임 공간 멤버가 해당 공간에서 종료(`ENDED`)된 최근 1년 내 지난 모임 내역을 조회하는 API를 제공한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - 인증된 스페이스 멤버가 `GET /api/spaces/:roomId/history`로 해당 공간의 최근 1년 이내 `ENDED` 모임 이력을 최신순으로 조회한다.
  - 아직 종료된 모임이 없거나 1년 내 기록이 없어도 오류가 아니라 빈 목록(`items: []`, `200 OK`)을 반환해 Figma 빈 상태 UI(`"아직 히스토리가 없어요"` / `"최근 1년 간 히스토리가 없어요"`)와 맞춘다.
  - 추후 `joinedAt` 제한(방식 B)으로 바꾸기 쉽게 `SpaceHistoryRepository` 조회 조건을 단일 메서드로 분리한다.
- **비목표 (Non-Goals):**
  - 페이지네이션(한 공간의 1년 회차 수 기준 과설계 방지), 지난 모임 수정/삭제 기능, `ENDED` 외 진행 중 모임(`COLLECTING`·`VOTING`·`VOTE_CLOSED`·`CONFIRMED`) 노출.
- **피할 것 (Anti-Goals):**
  - 다른 모임 공간의 이력을 섞지 않는다(`session.profile.spaceId === roomId` 검증).
  - 내부 컬럼(`pinHash`, `tokenHash`, `ownerProfileId`, `confirmedCandidateId`)을 응답에 노출하지 않는다.

## 3. 검토한 방식과 선택 (Approaches)
- **방식 A (선택): 공간 전체 최근 1년 `ENDED` 모임 조회**
  - Notion `FEAT-022` 요약("보존 기간과 새 모임원의 과거 기록 열람 범위는 1년") 및 Figma 시안(`"최근 1년 간 히스토리가 없어요"`)과 일치하며, 후발 참여 모임원도 공간의 지난 회차 이력을 함께 볼 수 있다.
  - 추후 방식 B로 전환할 경우 `SpaceHistoryRepository`의 `where` 기준 하한을 `max(oneYearAgo, profile.joinedAt)`로 바꾸는 1줄 수정으로 전환 가능하다.
- **방식 B (미선택): `profile.joinedAt` 이후 `ENDED` 모임만 필터링**
  - 가입 이전 기록을 가리는 대신 2회차 이후 합류 멤버가 1회차 이력을 보지 못하게 된다.

## 4. 결정 사항 및 API 계약

### 엔드포인트: `GET /api/spaces/:roomId/history`
- **인증·레이트 리밋:** `SessionAuthGuard` (`swyp_session`), `RateLimitGuard` (`space-history-get`, IP당 분당 60회)
- **권한·검증:**
  - `roomId`: UUID 형식 (`ZodValidationPipe(roomIdParamSchema)` → `400 VALIDATION_ERROR`)
  - `session.profile.spaceId !== roomId` → `403 FORBIDDEN` (`SPACE_ACCESS_DENIED`)
- **조회 필터 및 정렬 (`SpaceHistoryRepository`):**
  - `spaceId === roomId`
  - `status === 'ENDED'` AND `confirmedPlaceName !== null`
  - 보관 기간 1년: `endedAt >= oneYearAgo` (또는 `endedAt === null`인 시드 데이터 예외를 위해 `endedAt === null && scheduledAt >= oneYearAgo`), 여기서 `oneYearAgo`는 UTC 기준 현재 시각에서 1년 전(`setUTCFullYear(now.getUTCFullYear() - 1)`) — 1년 기준 기본 결정
  - 정렬: `scheduledAt DESC`, 동률 시 `createdAt DESC` (Figma 연/월/일 최신순 표시와 일치)
- **응답 (`200 OK`, `SpaceHistoryResponseDto`):**
  - `spaceId`: string (uuid)
  - `items`: 배열 (오래된 기록이 없거나 미종료 상태면 `[]`)
    - `meetingId`: string (uuid)
    - `name`: string (모임명)
    - `scheduledAt`: string (ISO 8601 date-time)
    - `endedAt`: string | null (ISO 8601 date-time)
    - `expectedMembers`: number
    - `participantCount`: number (`MeetingParticipantInput` 수)
    - `confirmedPlace`: `{ name: string; address: string; latitude: number; longitude: number }` (Figma 카드 `"오후 8:30 서울숲에서"` 및 위치 정보)

## 5. 모듈 구성 (Builder에게 위임)
- `SpaceModule` 내에 `SpaceHistoryController`, `SpaceHistoryService`, `SpaceHistoryRepository`, `space-history.entity.ts`, `dto/history.response.dto.ts`를 추가하고 기존 [architecture.md](file:///Users/purplemac5/PJ/swyp/backend/docs/architecture.md) 계층 분리 및 E2E 응답 모양 검증을 따른다.
