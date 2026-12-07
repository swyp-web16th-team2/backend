# SW2-131 카카오 공유 웹훅 및 Socket.IO 실시간 전파 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `POST /api/webhooks/kakao-share` 웹훅 검증·중복제거·`Meeting.sharedAt` 기록 및 Socket.IO `kakao:share:subscribe` → `kakao:share:success` 실시간 전파를 구현한다.

**Architecture:** `CorsIoAdapter`를 `setupApp`에 연결해 HTTP와 WebSocket(`allowRequest` Origin 검증 + `connectionStateRecovery`)에 일관된 CORS 정책을 적용한다. 새 `WebhookModule`은 `KakaoWebhookAuthGuard`(`Authorization: KakaoAK <KAKAO_ADMIN_KEY>` 상수 시간 검증, 미설정 시 503 fail-closed), `KakaoShareWebhookController`(`@HttpCode(200)`), `KakaoShareWebhookService`(`X-Kakao-Resource-ID` Redis 중복 방지 + `SpaceShareService.recordShare`), `KakaoShareGateway`(로컬 룸 emit + Redis Pub/Sub 파드 간 브리지)로 구성한다.

**Tech Stack:** NestJS 12, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `ioredis` (`RedisService`), Zod 4, Prisma (Phase 1 `SpaceModule`), Vitest + `socket.io-client`

**Spec:** `docs/superpowers/specs/2026-12-07-sw2-131-kakao-share-webhook-design.md`

## Global Constraints

- `CONTRIBUTING.md`: 커밋·PR 제목 `[SW2-131]` 형식 준수.
- `docs/architecture.md`: Controller → Service → Repository → `PrismaService` 계층 분리, `WebhookModule`은 `SpaceModule`이 export한 `SpaceShareService`만 호출하고 Prisma 문자열을 모듈 밖에서 참조하지 않는다.
- 비밀값 금지: 실제 카카오 어드민 키는 코드·문서·테스트·커밋에 절대 포함하지 않는다.
- 웹훅 경로 3초 내 응답 보장: IP 기반 `RateLimitGuard` 미적용, Redis 중복 체크·Pub/Sub은 fail-open 처리.
- HTTP 계약: `@HttpCode(HttpStatus.OK)`(`200 OK`), 미설정 시 `503`(`HttpExceptionFilter` 정책상 `INTERNAL_SERVER_ERROR`), 인증 실패 시 `401 KAKAO_WEBHOOK_UNAUTHORIZED`, `400 VALIDATION_ERROR`, `404 MEETING_NOT_FOUND`, `409 MEETING_SHARE_CLOSED`.

## Review Focus

- `transports: ['websocket']` 단독 핸드셰이크에서 허용되지 않은 `Origin` 헤더가 차단되고 허용된 `Origin` 및 무헤더 비브라우저 클라이언트는 통과하는지(`allowRequest`).
- `X-Kakao-Resource-ID`가 동일한 웹훅 재전송 시 2번째 요청은 `200 OK`를 반환하되 `kakao:share:success`를 재발행하지 않는지.
- `KAKAO_ADMIN_KEY` 미설정 시 서버·`/health`는 정상(`200`)이고 웹훅만 `503` fail-closed 되는지.
- `application/json`과 `application/x-www-form-urlencoded` 본문 모두 동일하게 파싱·검증되는지.
- `401`·`400`·`404`·`409`·`503` 실패 시 Socket.IO 클라이언트에 `kakao:share:success`가 발행되지 않는지.

---

### Task 1: Socket.IO 의존성 설치 및 `CorsIoAdapter` 연결

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `src/setup-app.ts`, `.env.example`
- Create: `src/cors-io.adapter.ts`, `src/cors-io.adapter.spec.ts`

- [ ] **Step 1: 패키지 설치**
  Run: `pnpm add @nestjs/websockets@^12.0.1 @nestjs/platform-socket.io@^12.0.1 socket.io@^4.8.0 && pnpm add -D socket.io-client@^4.8.0`
- [ ] **Step 2: `CorsIoAdapter` 단위 테스트 작성 (실패 확인)**
  - 허용 `Origin` 통과, 비허용 `Origin` 거부, `Origin` 없는 비브라우저 요청 통과, `connectionStateRecovery` 옵션 전달 검증.
- [ ] **Step 3: `CorsIoAdapter` 구현 및 `src/setup-app.ts` · `.env.example` 연결**
- [ ] **Step 4: 테스트 실행 및 통과 확인 (`pnpm test src/cors-io.adapter.spec.ts && pnpm run typecheck`)**

### Task 2: `WebhookModule` (`KakaoWebhookAuthGuard`, `KakaoShareGateway`, Service, Controller) 구현

**Files:**
- Create:
  - `src/modules/webhook/kakao-share-webhook.entity.ts`
  - `src/modules/webhook/dto/kakao-share-webhook.request.dto.ts`
  - `src/modules/webhook/dto/kakao-share-webhook.response.dto.ts`
  - `src/modules/webhook/kakao-webhook-auth.guard.ts`
  - `src/modules/webhook/kakao-webhook-auth.guard.spec.ts`
  - `src/modules/webhook/kakao-share.gateway.ts`
  - `src/modules/webhook/kakao-share.gateway.spec.ts`
  - `src/modules/webhook/kakao-share-webhook.service.ts`
  - `src/modules/webhook/kakao-share-webhook.service.spec.ts`
  - `src/modules/webhook/kakao-share-webhook.controller.ts`
  - `src/modules/webhook/kakao-share-webhook.controller.spec.ts`
  - `src/modules/webhook/webhook.module.ts`
- Modify: `src/app.module.ts`

- [ ] **Step 1: 가드·게이트웨이·서비스·컨트롤러 단위 테스트 선작성 (TDD)**
  - Guard: 미설정 `503`, 헤더 누락/잘못된 스킴/불일치 키 `401`, 정상 `KakaoAK <key>` 통과(대소문자 스킴·`timingSafeEqual`).
  - Gateway: `kakao:share:subscribe` UUID 검증 후 룸 조인, 잘못된 UUID 거부, `emitShareSuccess` Redis Pub/Sub publish + 미연결 시 로컬 폴백.
  - Service: `X-Kakao-Resource-ID` 중복 시 `recordShare`/`emitShareSuccess` 미호출 및 `duplicate: true` 반환, Redis 타임아웃/오류 fail-open, 정상 시 `SpaceShareService.recordShare({ spaceId, isHost: true })` → `emitShareSuccess`.
  - Controller: `POST /api/webhooks/kakao-share` `@HttpCode(200)` 반환 및 DTO 매핑.
- [ ] **Step 2: 구현 작성 및 `AppModule`에 `WebhookModule` 등록**
- [ ] **Step 3: 단위 테스트·린트·타입체크 실행 (`pnpm test src/modules/webhook/ && pnpm run lint && pnpm run typecheck`)**

### Task 3: E2E 테스트 (`test/kakao-share-webhook.e2e-spec.ts`) 및 전체 검증

**Files:**
- Create: `test/kakao-share-webhook.e2e-spec.ts`

- [ ] **Step 1: E2E 테스트 작성**
  - `app.listen(0)` + `socket.io-client` (`transports: ['websocket']`)
  - 허용되지 않은 Origin WebSocket 핸드셰이크 거부, 허용된 Origin 접속
  - `503` (미설정, `/health`는 정상), `401` (잘못된 키), `400` (`shareRequestId` 누락/비UUID), `404` (없는 방), `409` (`VOTE_CLOSED`) 모두 소켓 이벤트 미발행 확인
  - JSON 웹훅 (`200 OK`) → DB `Meeting.sharedAt` 기록 + `kakao:share:success` 실시간 수신
  - 동일 `X-Kakao-Resource-ID` 재전송 → `200 OK`, 소켓 이벤트 재발행 안 됨
  - `application/x-www-form-urlencoded` 웹훅 → `200 OK` + 소켓 수신 + 기존 `sharedAt` 보존
  - Swagger `/api/docs-json`에 `/api/webhooks/kakao-share` 등록 확인
- [ ] **Step 2: 전체 검증 (`format`, `lint`, Prisma grep 가드, `typecheck`, `build`, `pnpm test`, `pnpm run test:e2e`)**
- [ ] **Step 3: 커밋 → OpenQodex 리뷰 → PR 생성 (`labyrinth30`) 및 CI 통과 확인**
