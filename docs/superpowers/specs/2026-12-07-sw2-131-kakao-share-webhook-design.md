# SW2-131 카카오 공유 웹훅 및 Socket.IO 실시간 전파 (`POST /api/webhooks/kakao-share`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`FEAT-002` · `SPEC-002`)의 2단계 작업으로, 사용자가 카카오톡 공유를 완료했을 때 카카오 서버가 전송하는 **카카오톡 공유 웹훅(`POST /api/webhooks/kakao-share`)** 을 검증·처리해 `Meeting.sharedAt`을 1회 기록하고, 초대장 팝업에서 대기 중인 브라우저에 **Socket.IO(`kakao:share:success`)** 로 즉시 완료 알림을 전파한다.
- 프론트엔드([usePopupLetterSharedHook.tsx](file:///Users/purplemac5/PJ/swyp/frontend/src/entities/space/hooks/usePopupLetterSharedHook.tsx))는 이미 `socket.io-client`(`transports: ['websocket']`)로 `kakao:share:subscribe`를 보내고 `serverCallbackArgs: { shareRequestId: roomId }`와 함께 `kakao:share:success`를 구독하고 있어, 백엔드에 웹훅과 Socket.IO 게이트웨이를 붙이면 프론트 수정 없이 end-to-end로 동작한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - `POST /api/webhooks/kakao-share` 엔드포인트를 구현해 카카오 어드민 키(`Authorization: KakaoAK <KAKAO_ADMIN_KEY>`)를 상수 시간 비교(`timingSafeEqual`)로 검증한다.
  - 웹훅 본문(`application/json` 및 `application/x-www-form-urlencoded`)에서 `shareRequestId`(`roomId` UUID, 필수)와 시스템 필드 `CHAT_TYPE` · `HASH_CHAT_ID`(선택)를 Zod로 검증한다.
  - `X-Kakao-Resource-ID` 헤더 기반 중복 웹훅 재전송(`Redis SET NX`, fail-open)을 걸러내어 재시도 시 Socket.IO `kakao:share:success`가 중복 발행되지 않게 한다.
  - Phase 1의 `SpaceShareService.recordShare({ spaceId: shareRequestId, isHost: true })`를 재사용해 `COLLECTING` 최초 공유 시 `sharedAt`을 1회 원자적으로 기록하고, 공유 허용 상태(`COLLECTING`, `VOTING`)에서 성공 처리된 경우 해당 방(`share:${roomId}`)에 `"kakao:share:success"`를 전파한다.
  - `setupApp`에서 `CorsIoAdapter`를 연결해 HTTP 폴링과 `websocket` 단독 업그레이드 핸드셰이크 모두 동일한 `CORS_ORIGINS` 검증(`allowRequest`)을 적용한다.
  - k3s `RollingUpdate` 중 일시적으로 2개 파드가 공존할 때도 웹훅 파드 → 소켓 파드 간 이벤트가 전달되도록 `RedisService.configured` 환경에서 `ioredis` Pub/Sub 브리지를 연동한다.
- **비목표 (Non-Goals):**
  - 프론트엔드 코드(`usePopupLetterSharedHook.tsx`, `Button.LetterShare.tsx`, `Button.SpaceFormHeaderShare.tsx`) 수정.
  - Phase 1 REST 엔드포인트(`POST /api/spaces/:roomId/share`) 계약 변경.
  - `HttpExceptionFilter`의 5xx 마스킹 정책 변경.
- **피할 것 (Anti-Goals):**
  - `KAKAO_ADMIN_KEY` 또는 `Redis` 미설정으로 서버 부팅이나 `/health`가 실패하지 않는다(웹훅 인증 미설정 시 `503` fail-closed).
  - 카카오 웹훅 경로에 IP 기반 `RateLimitGuard`를 두어 카카오 NAT IP 차단이나 3초 응답 타임아웃(Redis 3초 대기)을 유발하지 않는다.
  - 인증 실패(`401`, `503`), 잘못된 입력(`400`), 존재하지 않는 방(`404`), 마감된 모임(`409`)에서 Socket.IO `kakao:share:success`를 발행하지 않는다.
  - 어드민 키 원문이나 요청 `Authorization` 헤더 값을 로그·응답에 남기지 않는다.

## 3. 검토한 방식과 선택 (Approaches)

### 3-1. 웹훅 수신 시 `Meeting.sharedAt` 기록 방식
- **선택지 A — 웹훅 수신 시 `isHost: true`로 공유 기록 + Socket.IO 전파 (선택):**
  - 현재 프론트가 `serverCallbackArgs`에 `{ shareRequestId: roomId }`만 실어 보내므로 프론트 수정 없이 **카톡 공유 완료 → DB `sharedAt` 기록 → 스낵바 표시**가 즉시 완성된다.
  - 인지된 트레이드오프(Codex 리뷰 확인): (1) 프론트가 추후 `serverCallbackArgs`에 방장/일회용 티켓을 추가하기 전까지는 일반 멤버의 카톡 공유도 `COLLECTING` 최초 시점이면 `sharedAt`을 기록할 수 있고, (2) 프론트가 방 단위(`roomId`)로만 구독하므로 같은 방의 다른 접속자 팝업도 함께 닫힐 수 있다. 이는 별도 프론트 연동 PR에서 `attemptId`/세션 티켓을 추가하면 하위 호환을 유지한 채 좁힐 수 있다.
- **선택지 B — 웹훅은 Socket.IO만 발행, DB 기록은 프론트가 REST API 재호출 (미선택):**
  - 프론트 수정이 반드시 수반되어야 DB에 `sharedAt`이 남으므로 현 시점 프론트 연동 속도와 맞지 않는다.

### 3-2. WebSocket 전송 계층 및 롤링 배포 대응
- **NestJS `@nestjs/websockets` + `@nestjs/platform-socket.io` + `socket.io` + `CorsIoAdapter` + 경량 `ioredis` Pub/Sub 브리지 (선택):**
  - 프론트가 `socket.io-client`(`transports: ['websocket']`)를 사용하므로 Socket.IO 프로토콜이 필수이며, `CorsIoAdapter`의 `allowRequest`로 WebSocket 단독 업그레이드 Origin도 강제할 수 있다.
  - `@socket.io/redis-adapter`를 별도 추가하는 대신 이미 주입 중인 `RedisService`(`ioredis`)로 `kakao:share:success` 1채널 Pub/Sub 브리지를 두면(미설정·장애 시 로컬 emit 폴백), 외부 패키지 없이 k3s `RollingUpdate` 순간에도 파드 간 유실을 막을 수 있다.
  - `connectionStateRecovery: { maxDisconnectionDuration: 120_000 }`를 켜서 일시적 네트워크 끊김 뒤 재접속 시 룸(`share:${roomId}`)과 놓친 이벤트를 자동 복구한다.

## 4. 상세 설계 및 계약 (Architecture & Contract)

### 4-1. Socket.IO 게이트웨이 (`KakaoShareGateway`)
- **네임스페이스 및 경로:** 루트 네임스페이스 `/`, 기본 Socket.IO 경로 `/socket.io` (`VITE_LETTER_SHARED_SOCKET_URL` 예: `https://swyp16th.duckdns.org`).
- **CORS (`CorsIoAdapter`):**
  - `IoAdapter`를 확장해 `setupApp(app, options)`에서 `app.useWebSocketAdapter(new CorsIoAdapter(app, options?.corsOriginsEnv))`로 등록한다.
  - `createIOServer(port, options)`에 다음 옵션을 적용한다:
    - `cors: { origin: allowedOrigins, credentials: true }`
    - `allowRequest(req, callback)`: 요청에 `Origin` 헤더가 있으면 `allowedOrigins` 포함 여부로 허용/거부(`transports: ['websocket']` 단독 핸드셰이크 보호), `Origin` 헤더가 없는 비브라우저 클라이언트(Node 테스트 등)는 Express CORS와 동일하게 허용.
    - `connectionStateRecovery: { maxDisconnectionDuration: 120_000 }`: 일시적 단절 복구.
- **클라이언트 → 서버 이벤트 (`kakao:share:subscribe`):**
  - 프론트는 `socket.emit('kakao:share:subscribe', roomId)`로 문자열 UUID를 보낸다.
  - 게이트웨이는 `roomIdParamSchema.safeParse(payload)`로 UUID를 검증한다.
  - 유효하면 `await client.join(shareRoomName(roomId))` (`share:${roomId}`)를 실행하고 `{ subscribed: true, spaceId: roomId }` ack를 반환한다.
  - 유효하지 않으면 룸에 넣지 않고 연결은 유지한 채 `{ subscribed: false }`를 반환한다.
- **서버 → 클라이언트 이벤트 (`kakao:share:success`):**
  - `emitShareSuccess(payload)`는 Redis가 연결된 환경이면 `kakao:share:success` Pub/Sub 채널로 publish(구독 중인 모든 파드가 로컬 룸에 emit), Redis 미설정·오류 시 즉시 로컬 `this.server.to(shareRoomName(payload.spaceId)).emit('kakao:share:success', payload)`로 폴백한다.
  - 페이로드 형태(개인정보·PIN·프로필 목록 미포함):
    - `spaceId`: string (`uuid`)
    - `meetingId`: string (`uuid`)
    - `sharedAt`: string | null (`ISO 8601`)
    - `votingAutoStartAt`: string | null (`ISO 8601`)
    - `chatType`: string | null (`CHAT_TYPE` 값 또는 `null`)

### 4-2. 카카오 공유 웹훅 (`POST /api/webhooks/kakao-share`)
- **HTTP 상태 및 가드 (`@HttpCode(HttpStatus.OK)`):**
  - `@UseGuards(KakaoWebhookAuthGuard)`만 적용하고 `RateLimitGuard`는 두지 않는다(카카오 공용 IP 차단 및 Redis 3초 대기 방지).
  - 환경 변수 `KAKAO_ADMIN_KEY`(공백 trim)가 비어 있으면 `AppException(HttpStatus.SERVICE_UNAVAILABLE, 'KAKAO_WEBHOOK_NOT_CONFIGURED', ...)`를 던지며, 전역 `HttpExceptionFilter` 정책(5xx 마스킹)에 의해 HTTP `503` + `{ code: 'INTERNAL_SERVER_ERROR', message: '일시적인 오류가 발생했습니다.' }`로 응답한다.
  - `Authorization` 헤더가 `KakaoAK <token>`과 일치하지 않거나 `sha256` 해시 + `timingSafeEqual` 비교에 실패하면 HTTP `401 UNAUTHORIZED` (`KAKAO_WEBHOOK_UNAUTHORIZED`).
- **요청 바디 (`kakaoShareWebhookRequestSchema`):**
  - `shareRequestId`: UUID (`roomIdParamSchema`, 누락/형식 오류 시 `400 VALIDATION_ERROR`; 깨진 JSON은 Express 바디 파서의 `400 BAD_REQUEST`)
  - `CHAT_TYPE`: `z.string().trim().min(1).optional()`
  - `HASH_CHAT_ID`: `z.string().trim().min(1).optional()`
  - Express 기본 JSON/URL-encoded 파서로 두 Content-Type 모두 동일 DTO로 검증한다.
- **중복 재전송 방지 (`X-Kakao-Resource-ID`) 및 비즈니스 처리:**
  1. `X-Kakao-Resource-ID` 헤더가 존재하고 `RedisService.configured`가 참이며 현재 연결 상태(`status === 'ready'`)일 때 먼저 `EXISTS kakao:webhook:resource:<id>`(실패 시 fail-open)로 이미 처리된 리소스 ID인지 확인한다. 이미 존재하면 `{ duplicate: true }`로 즉시 `200 OK`를 반환하고 DB 기록·소켓 발행을 생략한다.
  2. `await this.spaceShareService.recordShare({ spaceId: command.spaceId, isHost: true })` 호출 (`COLLECTING`·`VOTING` 허용, `404 MEETING_NOT_FOUND` / `409 MEETING_SHARE_CLOSED` 전파). 일시적 DB 오류 등으로 실패해도 아직 중복 키를 쓰지 않았으므로 카카오 재시도가 막히지 않는다.
  3. `recordShare` 성공 후 `SET kakao:webhook:resource:<id> 1 EX 86400 NX`로 처리 소유권을 확보(동시 경합으로 이미 점유된 경우 `duplicate: true` 반환)한 뒤 `this.kakaoShareGateway.emitShareSuccess({ ...dto, chatType: command.chatType ?? null })`를 호출하고 `200 OK`를 반환한다(`emitShareSuccess` 실패 시 기록한 중복 키를 즉시 삭제해 재시도를 허용).

### 4-3. 파일 배치 (`src/modules/webhook/`)
- `src/cors-io.adapter.ts`: `CorsIoAdapter` (`allowRequest` Origin 검증 + `connectionStateRecovery`)
- `src/modules/webhook/webhook.module.ts`: `WebhookModule` (`imports: [SpaceModule]`)
- `src/modules/webhook/kakao-share-webhook.entity.ts`: 도메인 타입·이벤트/채널 상수
- `src/modules/webhook/dto/kakao-share-webhook.request.dto.ts`: 요청 Zod 스키마 & Swagger DTO
- `src/modules/webhook/dto/kakao-share-webhook.response.dto.ts`: 응답 Swagger DTO (`duplicate?: boolean` 또는 동일 스키마)
- `src/modules/webhook/kakao-webhook-auth.guard.ts`: `KakaoWebhookAuthGuard`
- `src/modules/webhook/kakao-share.gateway.ts`: `KakaoShareGateway` (Redis Pub/Sub 브리지 + 로컬 폴백)
- `src/modules/webhook/kakao-share-webhook.service.ts`: `KakaoShareWebhookService` (`X-Kakao-Resource-ID` 중복 방지 + `SpaceShareService` + `KakaoShareGateway`)
- `src/modules/webhook/kakao-share-webhook.controller.ts`: `KakaoShareWebhookController` (`POST /webhooks/kakao-share`, `@HttpCode(200)`)
- 수정: `src/setup-app.ts`, `src/app.module.ts`, `package.json`, `.env.example`

## 5. 환경 변수 및 배포 연계 (주의사항)
- 백엔드 `.env.example`에 `KAKAO_ADMIN_KEY` 항목을 추가한다.
- **비밀값 원칙:** 실제 카카오 어드민 키는 레포(커밋·문서·PR)에 절대 저장하지 않는다. 운영 배포(`infra` 레포 및 k3s Secret `backend-kakao`)는 사용자 승인 후 별도 반영한다.

## 6. 빌더에게 남기는 구현 판단 범위
- `KakaoShareWebhookResponseDto`에서 중복 재전송(`duplicate`) 시에도 Swagger 계약 일관성을 유지할지(`sharedAt: null` 또는 기존 상태 조회 / `{ spaceId, ... }` 동일 DTO 반환)는 테스트 가능하게 단순한 형태로 결정한다(단, `400/401/404/409/503` 계약과 중복 시 `kakao:share:success` 미발행은 반드시 지킨다).
- `KAKAO_ADMIN_KEY`는 단위/E2E 테스트에서 환경 변수 또는 DI 옵션으로 주입 가능하게 구성한다.
- E2E 테스트는 `app.listen(0)` 기반 임시 포트에서 실제 `socket.io-client`(`transports: ['websocket']`)로 Origin 허용/차단, `kakao:share:subscribe` → `POST /api/webhooks/kakao-share`(JSON + form-urlencoded, `200 OK`) → `kakao:share:success` 수신, `X-Kakao-Resource-ID` 재전송 중복 미발행, `503`/`401`/`400`/`404`/`409`를 검증한다.
