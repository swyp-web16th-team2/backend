import { createHash, timingSafeEqual } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import {
  ErrorDetailDto,
  ErrorResponseDto,
} from './common/swagger/error-response.dto.js';
import { MeMeetingDto } from './modules/auth/dto/me.response.dto.js';
import {
  MyInputProposedPlaceDto,
  MyInputStartingPointDto,
} from './modules/space/dto/my-input.response.dto.js';
import { SpaceMeetingSummaryDto } from './modules/space/dto/space.response.dto.js';

const SWAGGER_PATH = 'docs';
const SWAGGER_PROTECTED_PATHS = [
  '/api/docs',
  '/api/docs-json',
  '/api/docs-yaml',
];
const SWAGGER_REALM = 'Basic realm="SWYP Swagger Docs"';

export interface SetupSwaggerOptions {
  user?: string;
  password?: string;
  nodeEnv?: string;
  allowPublic?: boolean;
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(actual: string, expected: string): boolean {
  return timingSafeEqual(sha256(actual), sha256(expected));
}

export function isValidBasicAuth(
  authorizationHeader: string | undefined,
  expectedUser: string,
  expectedPassword: string,
): boolean {
  if (typeof authorizationHeader !== 'string') {
    return false;
  }

  const match = /^Basic\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return false;
  }

  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex === -1) {
    return false;
  }

  const user = decoded.slice(0, separatorIndex);
  const password = decoded.slice(separatorIndex + 1);
  const userMatches = safeEqual(user, expectedUser);
  const passwordMatches = safeEqual(password, expectedPassword);
  return userMatches && passwordMatches;
}

type SwaggerAuthMode =
  | { kind: 'open' }
  | { kind: 'basic'; user: string; password: string }
  | { kind: 'misconfigured' };

export function resolveSwaggerAuthMode(
  options?: SetupSwaggerOptions,
): SwaggerAuthMode {
  const allowPublic =
    options && 'allowPublic' in options
      ? options.allowPublic === true
      : process.env.SWAGGER_PUBLIC?.trim().toLowerCase() === 'true';
  if (allowPublic) {
    return { kind: 'open' };
  }

  const user = options?.user ?? process.env.SWAGGER_USER ?? '';
  const password = options?.password ?? process.env.SWAGGER_PASSWORD ?? '';
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;

  if (user.length > 0 && password.length > 0) {
    return { kind: 'basic', user, password };
  }

  if (nodeEnv === 'production' || user.length > 0 || password.length > 0) {
    return { kind: 'misconfigured' };
  }

  return { kind: 'open' };
}

function createSwaggerAuthMiddleware(
  mode: Exclude<SwaggerAuthMode, { kind: 'open' }>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (mode.kind === 'misconfigured') {
      res.status(503).json({
        code: 'SWAGGER_NOT_CONFIGURED',
        message: 'Swagger 인증 정보가 설정되지 않았습니다.',
      });
      return;
    }

    if (
      !isValidBasicAuth(req.headers.authorization, mode.user, mode.password)
    ) {
      res.setHeader('WWW-Authenticate', SWAGGER_REALM);
      res.status(401).json({
        code: 'UNAUTHORIZED',
        message: '인증이 필요합니다.',
      });
      return;
    }

    next();
  };
}

const SWYP_API_DESCRIPTION = `SWYP 웹 16기 2팀 백엔드 API 문서입니다.

---

## 1. 기본 규칙 & 인증 쿠키 (\`swyp_session\`) & Swagger UI 테스트 순서

- **전역 경로 접두사**: 모든 API는 \`/api\` 아래에 마운트됩니다. (예외: 헬스 프로브 \`GET /\`, \`GET /health\`)
- **인증 쿠키 전송 필수 옵션**:
  - \`fetch\`: \`credentials: 'include'\`
  - \`axios\`: \`withCredentials: true\`
  - 주의: \`credentials: 'include'\`는 교차 출처 쿠키 전송에 필요하지만, 실제 브라우저 저장·전송에는 \`SameSite\`와 서드파티 쿠키 정책도 함께 적용됩니다. \`Set-Cookie\` 헤더는 브라우저 JS에서 읽을 수 없으므로 저장 여부는 \`GET /api/me\` 호출로 확인하세요.
- **쿠키 속성 및 수명**:
  - 이름: \`swyp_session\`
  - 속성: \`HttpOnly\`, \`Path=/api\`, \`SameSite=Lax\`(환경 변수 \`SESSION_COOKIE_SAME_SITE\`로 \`lax\` / \`strict\` / \`none\` 설정 가능)
  - \`Secure\`: \`SameSite=None\`이거나, \`NODE_ENV\`가 미설정이거나, 명시적 \`development\`·\`test\` 외의 환경이면 자동 적용
  - 수명: 인증 가드(\`SessionAuthGuard\`)가 통과할 때마다 \`min(현재 + 7일, 최초 생성 + 30일)\`로 슬라이딩 갱신
  - \`HttpOnly\`이므로 \`document.cookie\`로는 읽을 수 없습니다. 새로고침·초기 진입 시 \`GET /api/me\`를 호출해 로그인 여부와 현재 모임 상태를 확인하세요.
- **로컬 개발 · 운영 도메인 쿠키 정책 (\`SameSite=Lax\` & Chrome 로컬 예외 · Safari 프록시)**:
  - 운영 환경은 프론트(\`https://moit.seoul.kr\`) ↔ 백엔드(\`https://api.moit.seoul.kr\`) 동일 사이트로 연결되며, 서버 쿠키는 기본적으로 \`SameSite=Lax\`로 설정되어 있습니다(Bearer 토큰 인증 미사용). Chrome·Safari 모두 **배포 도메인(\`moit.seoul.kr\` → \`api.moit.seoul.kr\`)에서 동일 사이트 쿠키가 정상 동작**합니다.
  - **Chrome 로컬 개발(\`http://localhost:5173\`)**: \`CORS_ORIGINS\`에 허용된 \`localhost\` Origin 요청에는 서버가 동적으로 \`SameSite=None; Secure\` 쿠키를 발급하므로, **\`vite.config.ts\` 프록시 없이 \`https://api.moit.seoul.kr\`를 직접 호출(\`credentials: 'include'\` / \`withCredentials: true\`)해도 로그인 쿠키가 동작**합니다.
  - **Safari 로컬 개발**: Safari는 \`SameSite=None\`이어도 서드파티 쿠키를 기본 차단하므로, Safari로 로컬 테스트할 때만 아래 \`vite.config.ts\` 프록시를 켜서 동일 출처(\`localhost\`)로 요청하세요.
  \`\`\`ts
  // vite.config.ts (Safari 로컬 테스트 시 선택적 프록시 설정 — Chrome 직접 호출 시 불필요)
  server: {
    proxy: {
      '/api': { target: 'https://api.moit.seoul.kr', changeOrigin: true, secure: true },
      '/socket.io': { target: 'https://api.moit.seoul.kr', changeOrigin: true, secure: true, ws: true },
    },
  }
  \`\`\`
  - 직접 호출 시 HTTP \`baseURL\`과 Socket.IO URL은 \`https://api.moit.seoul.kr\`(프록시 사용 시 각각 \`''\`, \`window.location.origin\`)를 사용합니다.
- **조건부 응답 헤더 주의**:
  - 보호 엔드포인트는 \`SessionAuthGuard\`가 먼저 쿠키를 갱신한 뒤 컨트롤러·다른 가드·파이프가 실행되므로, 인증 후 발생한 \`400\`·\`403\`·\`404\`·\`409\`·\`429\`·\`500\` 응답에도 갱신된 \`Set-Cookie\`가 함께 내려갈 수 있습니다.
  - IP 레이트 리밋 가드(\`RateLimitGuard\`)를 통과한 뒤 발생한 \`4xx\`/\`5xx\` 응답(파일 업로드 \`multipart\` 파싱 오류 포함)에도 \`X-RateLimit-Limit\` / \`X-RateLimit-Remaining\` 헤더가 남을 수 있으며, 가드 이전 JSON 파싱 오류에는 붙지 않습니다.
- **CORS · CSRF 방어**: \`CORS_ORIGINS\` 환경 변수 목록에 포함된 Origin만 브라우저 HTTP 응답 접근이 허용됩니다(로컬 기본값: \`http://localhost:3000\`, \`http://localhost:5173\`, \`credentials: true\`). 또한 웹훅(\`POST /api/webhooks/kakao-share\`)을 제외한 상태 변경 요청은 \`application/x-www-form-urlencoded\`·\`text/plain\`·타 경로 \`multipart/form-data\` 폼 전송(\`415\`)과 미허용 \`Origin\`(\`403 CSRF_ORIGIN_DENIED\`)을 차단합니다.
- **프로필 사진 URL 제한**: \`photoUrl\`은 \`POST /api/uploads/profile-photo\`가 발급하는 설정된 Supabase Storage 공개 경로(\`<SUPABASE_URL>/storage/v1/object/public/<bucket>/profiles/...\`)만 허용합니다.
- **일시 / 타임존 규약**:
  - 요청(\`scheduledAt\`): **타임존 오프셋 포함 ISO 8601 필수** (예: \`2026-12-20T18:00:00+09:00\` 또는 \`Z\`). \`<input type="datetime-local">\` 원문처럼 오프셋이 없는 문자열은 거부되므로 화면에서 오프셋을 붙여 전송하세요.
  - 응답(\`scheduledAt\`, \`joinedAt\`, \`completedAt\`, \`endedAt\`, \`sharedAt\`, \`votingAutoStartAt\`, \`votingStartedAt\`, \`votingEndsAt\`, \`votingEndedAt\`, \`confirmedAt\`): 항상 **UTC ISO 8601** (예: \`2026-12-20T09:00:00.000Z\`)으로 직렬화됩니다.
- **공유 URL 진입 라우팅 기준표** (\`GET /api/spaces/:roomId\` 또는 \`GET /api/me\`의 \`meeting\` 기준):

  | \`status\` | \`isVotingCompleted\` | 이동 화면 |
  | --- | --- | --- |
  | \`COLLECTING\` | \`false\` | 초대장 / 입력 단계 |
  | \`VOTING\` | \`false\` | 투표 페이지 |
  | \`VOTE_CLOSED\` | \`true\` | 투표 결과 및 모임장 확정 대기 |
  | \`CONFIRMED\` · \`ENDED\` | \`true\` | 모임 홈 |

  - 후보 조회(\`GET /api/spaces/:roomId/candidates\`)에서 내 최신 선택, 제출 인원, 수동 마감 가능 여부, 마감 후 집계 및 확정 후보 ID를 제공합니다.
  - \`votingStartedAt\` · \`votingEndsAt\` · \`votingEndedAt\` · \`confirmedAt\`은 UTC ISO 8601이며 해당 시점 전에는 \`null\`입니다.
- **48시간 카운트다운 계산 규칙 (\`createdAt\` vs \`sharedAt\` vs \`votingAutoStartAt\`)**:
  - \`votingAutoStartAt\`은 모임장이 초대 링크를 처음 공유한 시각(\`sharedAt\`) + 48시간으로 서버가 계산해 내려주며, 공유 전에는 \`null\`입니다.
  - 따라서 화면 남은 시간 표시는 **\`votingAutoStartAt ?? addHours(createdAt, 48)\`** 규칙을 권장합니다(공유 완료 후에는 \`votingAutoStartAt\` 우선 사용, 공유 전 대기 화면에서는 \`createdAt + 48시간\`으로 fallback 계산).
- **현재 문서에 없는 후속 API 범위**:
  - 현재 Swagger에는 **모임 개설 · 초대 · 참가 · PIN 로그인 · 출발지/취향/장소 제안 · 수집 대기 현황(\`/inputs\`) · 공유 · 히스토리 · 프로필 · 업로드 · 장소 검색**이 제공됩니다.
  - 투표 마감 시각 \`votingEndsAt\`은 자동·수동 시작 시각에 48시간을 더한 값입니다.
- **Swagger UI Try-it-out 쿠키 인증 순서**:
  - 브라우저 보안 정책상 우측 상단 Authorize 입력으로 \`HttpOnly\` 쿠키(\`swyp_session\`)를 직접 주입할 수 없습니다.
  - 같은 API 출처의 Swagger UI에서 ① \`POST /api/spaces\` · \`POST /api/spaces/:roomId/profiles\` · \`POST /api/spaces/:roomId/session\` 중 하나를 실행해 쿠키를 발급받은 뒤 → ② \`GET /api/me\` → ③ 보호된 Space API → ④ \`DELETE /api/session\` 순서로 바로 테스트하세요.

---

## 2. 공통 에러 응답 포맷 & 5xx 마스킹 정책

전역 예외 필터(\`HttpExceptionFilter\`)가 처리하는 **애플리케이션 HTTP 에러(4xx/5xx)** 는 아래 JSON 형식으로 반환됩니다.

\`\`\`json
{
  "code": "VALIDATION_ERROR",
  "message": "입력값이 올바르지 않습니다.",
  "details": [
    {
      "field": "host.nickname",
      "reason": "닉네임은 2자 이상 8자 이하로 입력해 주세요."
    }
  ]
}
\`\`\`

- **\`code\`**: 프론트엔드 \`switch\` 분기용 기계 판독 코드(\`UPPER_SNAKE_CASE\`).
- **\`message\`**: 도메인·검증 예외(\`AppException\`)는 사용자에게 노출 가능한 한국어 안내 문구이지만, JSON/multipart 파서 및 Nest 프레임워크 예외(\`BAD_REQUEST\`, \`NOT_FOUND\`, \`PAYLOAD_TOO_LARGE\`, \`UNSUPPORTED_MEDIA_TYPE\` 등)는 **영어 메시지**가 내려올 수 있습니다. 따라서 UI 분기 및 사용자 안내 문구는 반드시 \`code\` 기준으로 처리·현지화하세요.
- **\`details\`**: **Zod 기반 400 \`VALIDATION_ERROR\`에서만** 포함되는 필드별 오류 배열입니다. 그 외 에러(파서 오류·파일 업로드 검증 오류 포함)에서는 \`details\` 키 자체가 생략됩니다. 경로 파라미터·루트 레벨 오류는 \`field: "_root"\`로 내려갑니다.
- **5xx 마스킹 정책**: 전역 \`HttpExceptionFilter\`가 처리하는 5xx(\`500\`, \`502\`, \`503\`) 응답은 HTTP 상태 코드만 유지하고, 보안상 내부 상세 코드/메시지를 숨기기 위해 응답 본문을 항상 아래 고정값으로 통일합니다. (일반 처리되지 않은 예외는 500으로 응답)
  \`\`\`json
  {
    "code": "INTERNAL_SERVER_ERROR",
    "message": "일시적인 오류가 발생했습니다."
  }
  \`\`\`
- **예외 3건**:
  1. \`GET /health\`의 503 프로브 응답만 계약 유지를 위해 \`{ status: "degraded", db, redis }\` 원형을 반환합니다.
  2. Swagger 문서 경로(\`/api/docs*\`)의 Basic Auth 미들웨어는 예외 필터를 거치지 않으므로 자체 401 \`UNAUTHORIZED\`(\`WWW-Authenticate\` 포함) / 503 \`SWAGGER_NOT_CONFIGURED\`를 반환합니다.
  3. **외부 API 장애**(카카오 로컬 검색 호출 실패·타임아웃)는 502 \`EXTERNAL_API_UNAVAILABLE\`을 마스킹하지 않고 그대로 반환합니다. 화면은 기존 공통 에러 화면("잠시 후 다시 시도해 주세요")을 그대로 써도 되고, 필요하면 \`code\`로 서버 오류와 구분할 수 있습니다. API 키 누락 같은 설정 오류(503)는 계속 마스킹됩니다.

### 전체 에러 코드 일람표

| HTTP | \`code\` | 발생 조건 | 프론트엔드 권장 처리 |
|---|---|---|---|
| 400 | \`VALIDATION_ERROR\` | Zod 요청 본문·\`roomId\` UUID 검증 실패(\`details\` 포함), 또는 업로드 파일 누락·빈 파일·매직바이트 불일치(\`details\` 없음) | \`details\`가 있으면 필드별 인라인 오류 표시, 없으면 \`code\`/\`message\` 기반 토스트 노출 |
| 400 | \`BAD_REQUEST\` | JSON 문법 오류(body-parser 파싱 실패) 또는 잘못된 multipart 업로드 형식(잘못된 필드명, 다중 파일, boundary 누락 등) | 영어 파서 문구 대신 \`code\` 기준으로 일반 입력/형식 오류 안내 |
| 401 | \`UNAUTHENTICATED\` | \`swyp_session\` 쿠키 누락(\`인증이 필요합니다.\`) 또는 만료·폐기됨(\`세션이 만료되었거나 유효하지 않습니다.\`) — 응답 \`Set-Cookie\`로 쿠키 자동 삭제 | 재시도 루프 중단 후 전역 인증 상태 초기화 및 해당 공간 재입장/생성 화면 이동 |
| 401 | \`INVALID_PIN\` | PIN 불일치 또는 공간에 존재하지 않는 \`profileId\` (쿠키 미삭제, 보안상 프로필 존재 여부 비노출) | PIN 입력 화면을 유지하고 "PIN을 다시 확인해 주세요" 안내 |
| 401 | \`KAKAO_WEBHOOK_UNAUTHORIZED\` | 카카오 웹훅 \`Authorization: KakaoAK ...\` 검증 실패 (쿠키 미삭제) | 서버 간 연동 키(\`KAKAO_ADMIN_KEY\`) 확인 |
| 403 | \`CSRF_ORIGIN_DENIED\` | 비웹훅 변경 요청에 허용되지 않은 교차 출처 \`Origin\`(\`null\` 포함) 전달 | 허용된 프론트 도메인 또는 API와 동일 출처에서 요청 전송 |
| 403 | \`SPACE_ACCESS_DENIED\` | 유효한 \`swyp_session\`이지만 요청한 \`:roomId\` 공간 소속이 아님 (문자열 일치 검사) | \`GET /api/me\`의 현재 \`space.id\`와 URL \`:roomId\`(소문자 UUID)를 비교해 해당 공간 재입장/참가 유도 |
| 403 | \`HOST_ONLY_ACTION\` | 모임장(\`isHost === true\`)이 아닌 일반 모임원이 \`PATCH /api/spaces/:roomId\` 또는 \`POST /api/spaces/:roomId/meetings\` 요청 | 모임장 전용 설정 버튼 비활성화 및 권한 없음 안내 |
| 404 | \`SPACE_NOT_FOUND\` | 존재하지 않는 \`roomId\` 모임 공간(또는 초대장·참가·재입장·설정 수정·랜덤 닉네임 조회 대상 누락) | 유효하지 않은 초대 링크 안내 화면 표시 |
| 404 | \`MEETING_NOT_FOUND\` | 대상 공간에 최신 모임 회차가 없음(\`inputs\`, \`my-input\`, \`share\`, \`PATCH /spaces/:roomId\`, \`webhooks/kakao-share\`) | 모임 정보 없음 안내 화면 표시 |
| 404 | \`NOT_FOUND\` | 등록되지 않은 API 경로/메서드 요청 | 요청 URL 경로 확인 |
| 409 | \`SPACE_FULL\` | 모임 공간 정원 **8명 도달**(\`currentMembers >= 8\`)로 신규 참가 불가 (\`MEETING_JOIN_CLOSED\` 이후 검사) | 정원 마감 안내 후 기존 모임원이면 PIN 재입장 탭 유도 |
| 409 | \`NICKNAME_TAKEN\` | 동일 모임 공간 내 닉네임 중복 (생성·참가·프로필 수정) | 다른 닉네임 입력 유도 |
| 409 | \`MEETING_JOIN_CLOSED\` | \`VOTE_CLOSED\` 이후 상태로 신규 모임원 참가 불가 (만석과 동시에 겹치면 \`SPACE_FULL\`보다 우선 반환) | 신규 참가 불가 안내 후 기존 모임원 PIN 재입장 유도 |
| 409 | \`MEETING_INPUT_CLOSED\` | \`COLLECTING\` 상태가 아니어서 출발지·취향·장소 제안 수정 불가 | 최신 상태(\`GET /api/me\`) 다시 조회해 읽기 전용/투표 화면으로 전환 |
| 409 | \`MEETING_SHARE_CLOSED\` | \`VOTE_CLOSED\` 이후 상태로 초대 공유 기록 불가 | 최신 상태(\`GET /api/me\`) 다시 조회해 현재 단계 화면으로 전환 |
| 409 | \`MEETING_ALREADY_ENDED\` | \`ENDED\` 상태 모임 회차의 \`meetingName\` 또는 \`scheduledAt\` 수정 시도 (\`spaceName\` 단독 수정은 허용) | 종료된 모임 안내 및 수정 차단 |
| 409 | \`MEETING_ALREADY_IN_PROGRESS\` | 직전 모임이 \`COLLECTING\`·\`VOTING\`·\`VOTE_CLOSED\` 진행 중일 때 \`POST /api/spaces/:roomId/meetings\` 요청 | 진행 중인 모임 확인 화면으로 이동 |
| 413 | \`PAYLOAD_TOO_LARGE\` | 업로드 파일 **5 MiB 도달/초과**(\`>= 5,242,880\` 바이트, 허용은 5 MiB 미만), 또는 JSON/URL-encoded 기본 본문 한도(100 KiB) 초과 | 5 MiB 미만 이미지 선택 또는 요청 크기 축소 안내 |
| 415 | \`UNSUPPORTED_MEDIA_TYPE\` | 업로드에서 \`multipart/form-data\` 외의 \`multipart/*\` 타입 요청, 비웹훅 변경 요청의 폼 본문(\`x-www-form-urlencoded\`/\`text/plain\`/타 경로 \`multipart/form-data\`), 또는 미지원 문자셋 | JSON 요청은 \`application/json\`, 파일 업로드만 \`FormData\`로 전송 |
| 429 | \`PIN_ATTEMPTS_EXCEEDED\` | \`roomId + profileId\` 기준 IP 가드·Zod 통과 후 PIN 검증 전 차감. 60초 창 내 1~5회 실패는 \`401 INVALID_PIN\`, 5회차에 60초 잠금 재고정 후 **6회차 시도부터 PIN이 맞아도 \`429\`** 반환 (Redis 장애 시 Pod별 인메모리 버킷으로 폴백) | \`Retry-After\` 헤더(읽힐 때) 또는 60초 대기 후 재입력 유도 |
| 429 | \`TOO_MANY_REQUESTS\` | IP 기준 분당 레이트 리밋 초과 (PIN 엔드포인트에서는 IP 가드가 먼저 걸리면 이 코드 반환) | \`Retry-After\` 헤더(읽힐 때) 또는 잠시 대기 후 재시도 안내 |
| 500 / 502 / 503 | \`INTERNAL_SERVER_ERROR\` | 서버 예외·DB 오류(500), Supabase Storage 장애·10초 타임아웃 또는 카카오 장소 검색 장애·5초 타임아웃(502), 서버 보안/저장소/카카오 키(\`KAKAO_REST_API_KEY\`, \`KAKAO_ADMIN_KEY\`) 설정 누락(503) | \`code\` 기준으로 "일시적인 오류가 발생했습니다." 안내 및 재시도 버튼 제공 |

---

## 3. 통신 실패(네트워크·CORS·프록시·타임아웃) 상황별 프론트엔드 공통 처리 순서

실제 브라우저 환경에서는 백엔드 \`ErrorResponseDto\` JSON 외의 통신 실패도 발생합니다. 공통 HTTP 클라이언트 인터셉터에서 아래 **5단계 순서**로 구분해 처리하세요.

1. **HTTP 응답 자체가 없는 경우 (네트워크 단절 · CORS 차단 · 타임아웃/취소)**
   - \`fetch\`: 네트워크 단절·DNS 실패·CORS 차단 시 \`TypeError\`가 발생하고, \`AbortController\`/\`AbortSignal.timeout\` 취소·타임아웃 시 \`AbortError\`/\`TimeoutError\`가 발생합니다.
   - \`axios\`: \`err.response === undefined\`이며 \`err.code\`가 \`'ERR_NETWORK'\`, \`'ECONNABORTED'\`, \`'ERR_CANCELED'\` 등으로 옵니다.
   - **주의**: \`err.response.data.code\`에 null 체크 없이 접근하면 런타임 크래시가 발생합니다. 반드시 \`err.response\` 존재 여부를 먼저 확인한 뒤 네트워크/타임아웃 오류 UI로 분기하세요.
2. **응답 수신 후 본문 파싱 & \`ErrorResponseDto\` 확인**
   - \`204 No Content\`(\`DELETE /api/session\`), 빈 본문, 또는 리버스 프록시(Ingress)가 내려주는 HTML 에러 페이지(\`502\`/\`503\`/\`504\`/프록시 \`413\`)에서 \`await res.json()\`이 예외를 던질 수 있습니다.
   - **대응**: \`res.status === 204\` 및 \`Content-Type: application/json\` 여부를 확인하거나 \`try { body = await res.json(); } catch { body = null; }\`로 안전하게 파싱한 뒤 \`body?.code\` 존재 여부로 백엔드 오류와 프록시 오류를 구분하세요.
3. **업로드 \`502\` vs 프록시 \`502\`/\`503\`/\`504\`/\`413\` 구분**
   - \`POST /api/uploads/profile-photo\`는 내부적으로 **Supabase Storage 요청에 10초 타임아웃**을 걸며, 업스트림 네트워크 오류·타임아웃·오류 응답 시 백엔드가 \`502\` + \`{ code: "INTERNAL_SERVER_ERROR", message: "일시적인 오류가 발생했습니다." }\`를 반환합니다.
   - 반면 리버스 프록시(Ingress)가 먼저 차단·타임아웃한 \`502\`/\`503\`/\`504\`/\`413\`은 백엔드 JSON이 아닌 HTML/빈 본문일 수 있으므로 2단계 방어가 필수입니다.
4. **\`429\` 응답 처리 및 \`Retry-After\` 헤더 접근**
   - 먼저 \`body?.code\`로 \`PIN_ATTEMPTS_EXCEEDED\`와 \`TOO_MANY_REQUESTS\`를 구분하세요.
   - 백엔드는 \`429\`에 \`Retry-After\`(초 단위 정수), \`X-RateLimit-Limit\`, \`X-RateLimit-Remaining\` 헤더를 내려주며, CORS \`Access-Control-Expose-Headers\`에도 3개 헤더가 포함되어 있습니다.
   - 다만 앞단 리버스 프록시(Ingress 등)가 노출 헤더를 덮어쓰는 환경에서는 브라우저 JS의 \`res.headers.get('Retry-After')\`가 \`null\`일 수 있으므로, 값이 읽힐 때만 정수 초로 카운트다운을 표시하고 \`null\`이면 기본 대기(예: 60초) 또는 안내 문구로 폴백하세요.
5. **\`401 UNAUTHENTICATED\` vs \`401 INVALID_PIN\` 구분**
   - 보호 API의 \`401 UNAUTHENTICATED\`는 \`SessionAuthGuard\`가 \`Set-Cookie\`로 쿠키를 즉시 삭제하므로, **오직 \`UNAUTHENTICATED\`일 때만** 재시도 루프를 중단하고 전역 인증 상태를 비운 뒤 해당 공간 재입장 화면으로 이동하세요.
   - \`POST /api/spaces/:roomId/session\`의 \`401 INVALID_PIN\`은 기존 쿠키를 삭제하지 않으므로 PIN 입력 화면을 유지하고 재입력을 안내하세요.

---

## 4. 화면별 API 호출 순서 & 스페이스/프로필 전환 규약

- **모임 개설**: (선택) \`GET /api/nicknames/random\` · \`POST /api/uploads/profile-photo\` → \`POST /api/spaces\` (세션 쿠키 발급, 기존 쿠키 미폐기) → (선택) \`GET /api/places/search\` → 내 입력 저장 \`PUT /api/spaces/:roomId/my-input\` → 카카오톡 공유 연동
- **초대 링크 신규 참가**: \`GET /api/spaces/:roomId\`(초대장·\`isFull\`·상태 확인) → (선택) \`GET /api/nicknames/random?roomId=:roomId\` · \`POST /api/uploads/profile-photo\` → \`POST /api/spaces/:roomId/profiles\` (기존 세션 폐기 후 새 쿠키 발급) → (선택) \`GET /api/places/search\` → \`PUT /api/spaces/:roomId/my-input\`
- **기존 모임원 PIN 재입장**: \`GET /api/spaces/:roomId/profiles\`(프로필 목록 선택) → \`POST /api/spaces/:roomId/session\`(PIN 검증·기존 세션 폐기 후 새 쿠키 발급, 정원·상태 무관 허용 · 응답 \`meeting.myInput\`으로 취향 입력 완료 여부 즉시 판별) → \`COLLECTING\` 미완료 시 \`PUT /api/spaces/:roomId/my-input\`, \`COLLECTING\` 완료 시 대기방(\`GET /inputs\`), \`VOTING\` 시 투표, \`isVotingCompleted=true\` 시 모임 홈 이동 (참고: 입력 **수정** \`PUT\`은 \`COLLECTING\`에서만 허용)
- **후보 조회 및 투표 시작 (SW2-132)**: 모임원은 \`GET /api/spaces/:roomId/candidates\`로 현재 후보를 조회합니다. 모임장은 \`POST /api/spaces/:roomId/meetings/:meetingId/voting/start\`로 최신 회차의 투표를 시작할 수 있습니다. \`meeting:collecting:updated\` 수신 시 \`GET /inputs\`의 \`meetingStatus\`를 확인하고 \`VOTING\`이면 고정된 후보 목록을 조회하세요.
- **취향 수집 대기 현황**: \`GET /api/spaces/:roomId/inputs\`(완료 멤버 목록·출발지·\`canStartVoting\`·타이머 기준 시각 조회) + Socket.IO \`meeting:collecting:subscribe\`로 \`meeting:collecting:updated\` 수신 시 \`GET /inputs\` 재조회
- **프로필 · 모임 설정 수정**: 내 닉네임·사진 변경 \`PATCH /api/me\` (사진 삭제는 \`photoUrl: null\`), 모임장 전용 공간명·모임명·일시 변경 \`PATCH /api/spaces/:roomId\`
- **새 모임(회차) 추가**: 기존 모임 공간에서 직전 모임 확정(\`CONFIRMED\`) 또는 종료(\`ENDED\`) 후 모임장 전용 \`POST /api/spaces/:roomId/meetings\` → 기존 멤버/세션 유지 상태로 새 \`COLLECTING\` 회차 시작 → \`PUT /api/spaces/:roomId/my-input\` 및 초대 공유 진행
- **새로고침 / 앱 재진입 복원**: \`GET /api/me\` → \`200\`이면 \`profile\`, \`space\`, \`meeting\`(\`null\`일 수도 있는 정상 200)으로 화면 복원, \`401 UNAUTHENTICATED\`면 비로그인 처리
- **다중 스페이스 · 프로필 전환**: 동일 API 호스트에서는 \`swyp_session\` 쿠키가 1개만 유지됩니다. \`GET /api/me\`로 현재 쿠키 소속 \`space.id\`를 확인하고, 다른 공간(\`403 SPACE_ACCESS_DENIED\`)이나 다른 프로필로 전환할 때는 필요 시 \`DELETE /api/session\`(204) 후 대상 공간의 신규 참가/PIN 재입장을 호출하고 \`GET /api/me\`를 다시 조회하세요.
- **지난 모임 히스토리**: \`GET /api/spaces/:roomId/history\` (최근 1년 이내 \`ENDED\` 모임, 없으면 \`items: []\`)
- **로그아웃**: \`DELETE /api/session\` (토큰이 없어도 204 반환) → 프로필 선택 화면 이동

---

## 5. 실시간 이벤트 (Socket.IO — 카카오톡 공유 · 취향 수집 대기)

- **Socket.IO 연결 공통 규칙 (필수 확인)**:
  - **접속 주소**: API 서버 루트 도메인(\`https://api.moit.seoul.kr\`, Vite 프록시 사용 시 \`window.location.origin\`) — **뒤에 \`/api\`를 붙이지 마세요.** (\`path: '/socket.io'\`, 기본 네임스페이스 \`/\`)
  - **구독 인자 타입**: \`{ roomId }\` 객체가 아니라 **순수 문자열 \`roomId\`(UUID)** 만 emit 합니다. 객체를 보내면 \`{ subscribed: false }\`가 반환됩니다.
  - **리스너 위치**: \`connect_error\`와 수신 이벤트 리스너(\`kakao:share:success\`, \`meeting:collecting:updated\`)는 \`connect\` 콜백 안이 아니라 **\`io()\` 생성 직후 최상위**에 등록하고, \`socket.on('connect', ...)\` 내부에서는 구독 emit만 재호출하세요.

### 5-1. 카카오톡 공유 완료 수신 (\`kakao:share:*\`)

모임장이 카카오톡 공유를 완료하면 카카오 서버가 \`POST /api/webhooks/kakao-share\`를 호출하고, 백엔드가 구독 중인 프론트엔드 클라이언트에 Socket.IO 이벤트를 전파합니다. (카카오 디벨로퍼스 콘솔에는 웹훅 URL \`https://<api-domain>/api/webhooks/kakao-share\`를 **POST 메서드**로 등록해야 하며, 카카오 사양상 3초 이내 2xx 응답이 필요합니다.)

- **연결 & 권장 순서**:
  1. \`socket.on('kakao:share:success', handler)\` · \`socket.on('connect_error', ...)\` 리스너 먼저 등록
  2. Socket.IO 클라이언트(\`socket.io-client\`)로 API 서버 루트(\`path: '/socket.io'\`) 연결
  3. \`kakao:share:subscribe\`에 **문자열 \`roomId\`(UUID)** emit 후 ack \`{ subscribed: true, spaceId }\` 확인 (UUID 형식과 실제 공간 존재 여부만 검증하며 세션·공간 멤버십은 확인하지 않음. 잘못된 형식이거나 존재하지 않는 공간이면 \`{ subscribed: false }\`)
  4. 카카오 공유 SDK 호출 (\`serverCallbackArgs: { shareRequestId: roomId }\`)
- **프론트엔드 TypeScript 연동 예시 (그대로 복사 사용)**:
  \`\`\`ts
  import { io, type Socket } from 'socket.io-client';

  interface KakaoShareSuccessPayload {
    spaceId: string;
    meetingId: string;
    sharedAt: string | null;
    votingAutoStartAt: string | null;
    chatType: string | null;
  }

  // Vite 프록시를 켠 경우 window.location.origin, 직접 연결 시 'https://api.moit.seoul.kr' (끝에 /api 금지)
  const SOCKET_URL = 'https://api.moit.seoul.kr';

  export function connectKakaoShareSocket(
    roomId: string,
    onShareSuccess: (payload: KakaoShareSuccessPayload) => void,
  ): () => void {
    const socket: Socket = io(SOCKET_URL, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });

    const subscribe = () => {
      // 객체({ roomId })가 아니라 순수 UUID 문자열만 전달해야 함
      socket.emit('kakao:share:subscribe', roomId, (ack: { subscribed: boolean; spaceId?: string }) => {
        if (!ack?.subscribed) {
          console.warn('kakao:share:subscribe 실패:', roomId);
        }
      });
    };

    socket.on('connect_error', (err) => console.error('Socket connect_error:', err));
    socket.on('kakao:share:success', onShareSuccess);
    socket.on('connect', () => {
      subscribe();
      // 120초 초과 끊김 등 재연결 복구 실패 시 읽기 전용 GET /share로 누락 상태 확인 (POST /share 자동 호출 금지)
      if (!socket.recovered) {
        // fetch('/api/spaces/' + roomId + '/share', { credentials: 'include' });
      }
    });

    return () => {
      socket.off('kakao:share:success', onShareSuccess);
      socket.disconnect();
    };
  }

  // 카카오 공유 SDK 호출 시 serverCallbackArgs에 반드시 shareRequestId(= roomId)를 전달해야 웹훅이 매칭됨
  // window.Kakao.Share.sendDefault({ ..., serverCallbackArgs: { shareRequestId: roomId } });
  \`\`\`
- **CORS 검증**:
  - HTTP CORS는 브라우저 응답 접근 허용 헤더를 제어하고, Socket.IO는 연결 요청(\`allowRequest\`) 시 \`CORS_ORIGINS\` 목록으로 Origin을 직접 검증합니다(Origin 헤더가 없는 비브라우저 클라이언트는 허용, \`CORS_ORIGINS\`에 \`*\` 포함 시 소켓만 \`credentials: false\`로 처리).
  - 미허용 Origin은 연결이 거부되며 클라이언트에는 전송 방식에 따라 \`websocket error\` / \`xhr poll error\` 등 다양한 \`connect_error\` 메시지가 전달될 수 있으므로 **메시지 문자열로 분기하지 말고 \`connect_error\` 이벤트 기준으로 처리하세요.**
- **수신 이벤트 (\`kakao:share:success\`)**:
  - 이 이벤트는 웹훅(\`POST /api/webhooks/kakao-share\`) 처리 경로에서만 발행되며(웹훅 요청에는 세션 정보가 없어 검증된 콜백은 공유 기록 시 \`isHost: true\` 기준으로 처리), \`sharedAt\`, \`votingAutoStartAt\`, \`chatType\`은 상황에 따라 \`null\`일 수 있습니다.
  - 웹훅 중복 방지는 \`X-Kakao-Resource-ID\`가 전달되고 Redis가 가용(개별 조회·저장 명령당 300ms 내 응답)할 때만 동작하므로 프론트엔드 수신 핸들러도 멱등하게 처리하세요.
  \`\`\`json
  {
    "spaceId": "550e8400-e29b-41d4-a716-446655440000",
    "meetingId": "660e8400-e29b-41d4-a716-446655440000",
    "sharedAt": "2026-12-07T06:00:00.000Z",
    "votingAutoStartAt": "2026-12-09T06:00:00.000Z",
    "chatType": "DirectChat"
  }
  \`\`\`
- **재연결 주의사항**:
  - 서버는 단일 인스턴스 메모리 기반 \`connectionStateRecovery\`(최대 120초)를 설정해 두었습니다(Redis Pub/Sub는 이벤트 전파용이며 인스턴스 간 복구 상태를 공유하지는 않음).
  - 120초 초과 끊김이나 백그라운드 복귀로 \`socket.recovered === false\`인 경우 \`kakao:share:subscribe\`를 다시 emit 하고, 누락된 공유 결과 복구가 필요하면 **읽기 전용 \`GET /api/spaces/:roomId/share\`**를 호출하세요. **재연결 시 \`POST /api/spaces/:roomId/share\`를 자동으로 호출하지 마세요** — 모임장이 아직 실제로 공유하지 않은 \`COLLECTING\` 상태라면 그 호출 자체가 \`sharedAt\`을 기록해 버립니다. \`POST /api/spaces/:roomId/share\`는 실제 공유 완료가 확인된 경우에만 호출하세요.

### 5-2. 취향 수집 대기 화면 실시간 갱신 (\`meeting:collecting:*\`)

취향 수집 대기 화면에서 모임원이 투표 시작 전(\`COLLECTING\` 상태)에 출발지·취향·장소 제안 입력을 완료·수정(\`PUT /api/spaces/:roomId/my-input\`)하거나 투표가 시작되면 구독 중인 클라이언트에 경량 갱신 신호가 전달됩니다. 신규 참가(\`POST /api/spaces/:roomId/profiles\`)·설정 수정(\`PATCH /api/spaces/:roomId\`)·새 모임 추가(\`POST /api/spaces/:roomId/meetings\`) 시에는 발행되지 않으며, DB 커밋이 끝난 뒤에만 발행되므로 실패·롤백된 요청은 푸시되지 않습니다.

- **중요 — 상세 데이터는 재조회**: \`swyp_session\` 쿠키는 \`Path=/api\` 전용이라 \`/socket.io\` 핸드셰이크에 전달되지 않습니다. 그래서 출발지명·\`isMe\` 같은 개인화·상세 정보는 소켓 payload에 싣지 않고 집계 수치만 보냅니다. **이벤트를 받으면 \`GET /api/spaces/:roomId/inputs\`를 다시 호출해 화면을 갱신하세요.**
- **연결 & 권장 순서**:
  1. \`socket.on('meeting:collecting:updated', handler)\` 리스너 먼저 등록
  2. API 서버 루트(\`path: '/socket.io'\`)로 연결
  3. \`meeting:collecting:subscribe\`에 **문자열 \`roomId\`(UUID)** emit 후 ack 확인: \`{ subscribed: true, spaceId }\` (UUID 형식 오류이거나 존재하지 않는 공간이면 \`{ subscribed: false }\`. 세션·멤버십은 확인하지 않음)
- **수신 이벤트 (\`meeting:collecting:updated\`)**: \`trigger\`는 \`input_updated\`(입력 완료·수정) 또는 \`voting_started\`(투표 시작), \`ballot_updated\`(투표 제출·변경), \`voting_closed\`(마감), \`place_confirmed\`(장소 확정)입니다. 여러 요청이 겹치면 순서가 바뀌어 도착할 수 있으므로 이벤트는 **재조회 트리거로만 사용**하고 핸들러는 멱등하게 처리하세요.
  \`\`\`json
  {
    "spaceId": "550e8400-e29b-41d4-a716-446655440000",
    "meetingId": "660e8400-e29b-41d4-a716-446655440000",
    "expectedMembers": 4,
    "currentMembers": 3,
    "completedMembers": 2,
    "trigger": "input_updated",
    "updatedAt": "2026-12-07T06:00:00.000Z"
  }
  \`\`\`
- **투표 시작 조건**: 입력 완료자가 2명 이상이고 후보가 있을 때, 다음 중 하나를 충족하면 \`VOTING\`으로 전환되고 \`voting_started\` 이벤트가 발행됩니다.
  - 설정 인원 전원이 입력을 완료하면(\`completedMembers >= expectedMembers\`) 버튼 클릭 없이 자동으로 시작됩니다.
  - 모임장이 \`POST /api/spaces/:roomId/meetings/:meetingId/voting/start\`를 호출하면 수동으로 시작됩니다.
  - 최초 공유(\`sharedAt\`) 후 48시간이 지나면 자동으로 시작됩니다.
- **투표 화면 이동**: \`PUT /api/spaces/:roomId/my-input\` 처리 중 해당 회차의 투표가 자동 시작되면 응답에 \`meetingStatus: 'VOTING'\`이 반환됩니다. 입력 제출자는 이 응답을 받으면 소켓 이벤트를 기다리지 않고 투표 화면으로 이동할 수 있습니다. 대기 화면에서는 이벤트 수신 후 \`GET /api/spaces/:roomId/inputs\`를 재조회하고 \`meetingStatus === 'VOTING'\`이면 투표 화면으로 이동하세요.
- **재연결**: \`socket.recovered === false\`이면 \`meeting:collecting:subscribe\`를 다시 emit 하고 \`GET /api/spaces/:roomId/inputs\`로 누락분을 복구하세요.
- **프론트엔드 TypeScript 연동 예시 (그대로 복사 사용)**:
  \`\`\`ts
  import { io, type Socket } from 'socket.io-client';

  interface CollectingUpdatedPayload {
    spaceId: string;
    meetingId: string;
    expectedMembers: number;
    currentMembers: number;
    completedMembers: number;
    trigger: 'input_updated' | 'voting_started' | 'ballot_updated' | 'voting_closed' | 'place_confirmed';
    updatedAt: string;
  }

  const SOCKET_URL = 'https://api.moit.seoul.kr';

  export function connectCollectingSocket(
    roomId: string,
    refetchInputs: () => void,
  ): () => void {
    const socket: Socket = io(SOCKET_URL, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });

    const handleUpdated = (_payload: CollectingUpdatedPayload) => {
      // 상세 멤버·출발지·isMe·canStartVoting은 GET /api/spaces/:roomId/inputs 재조회로 갱신
      refetchInputs();
    };

    socket.on('connect_error', (err) => console.error('Socket connect_error:', err));
    socket.on('meeting:collecting:updated', handleUpdated);
    socket.on('connect', () => {
      socket.emit('meeting:collecting:subscribe', roomId, (ack: { subscribed: boolean; spaceId?: string }) => {
        if (!ack?.subscribed) {
          console.warn('meeting:collecting:subscribe 실패:', roomId);
        }
      });
      if (!socket.recovered) {
        refetchInputs();
      }
    });

    return () => {
      socket.off('meeting:collecting:updated', handleUpdated);
      socket.disconnect();
    };
  }
  \`\`\``;

export function setupSwagger(
  app: INestApplication,
  options?: SetupSwaggerOptions,
): void {
  const authMode = resolveSwaggerAuthMode(options);
  if (authMode.kind === 'misconfigured') {
    Logger.warn(
      'SWAGGER_USER 또는 SWAGGER_PASSWORD가 설정되지 않아 Swagger 접근이 차단됩니다.',
      'Swagger',
    );
  }
  if (authMode.kind !== 'open') {
    app.use(SWAGGER_PROTECTED_PATHS, createSwaggerAuthMiddleware(authMode));
  }

  const config = new DocumentBuilder()
    .setTitle('SWYP API')
    .setDescription(SWYP_API_DESCRIPTION)
    .setVersion('0.0.1')
    .addTag(
      'Space',
      '모임 공간 생성, 새 모임 회차 추가, 초대장 조회, 랜덤 닉네임 추천, 신규 참가, PIN 재입장, 모임·공간 설정 수정, 출발지·취향·장소 제안, 취향 수집 대기 현황 조회, 공유 기록, 히스토리 조회',
    )
    .addTag('Place', '카카오 로컬 키워드 장소 검색 프록시')
    .addTag(
      'Auth',
      '현재 세션 복원(/api/me), 내 프로필 수정(PATCH /api/me), 로그아웃(/api/session)',
    )
    .addTag('Upload', '프로필 사진 이미지 업로드 (Supabase Storage)')
    .addTag(
      'Webhook',
      '외부 서비스 콜백 수신 (카카오톡 공유 완료 웹훅 및 Socket.IO 연계)',
    )
    .addTag('Health', '인프라(DB·Redis) 연결 상태 헬스 체크')
    .addTag('App', '서버 기본 동작 확인')
    .addCookieAuth(
      'swyp_session',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'swyp_session',
        description:
          '스페이스 참여자 세션 쿠키 (HttpOnly · Path=/api · 브라우저 요청 시 credentials: "include" 필수)',
      },
      'swyp_session',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'Authorization',
        description:
          '카카오 웹훅 어드민 키 인증 헤더 (접두사 `KakaoAK ` 포함 입력, 예: `KakaoAK <KAKAO_ADMIN_KEY>`)',
      },
      'kakao_admin_key',
    )
    .build();

  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    () =>
      SwaggerModule.createDocument(app, config, {
        extraModels: [
          ErrorResponseDto,
          ErrorDetailDto,
          MeMeetingDto,
          SpaceMeetingSummaryDto,
          MyInputStartingPointDto,
          MyInputProposedPlaceDto,
        ],
      }),
    {
      useGlobalPrefix: true,
      customSiteTitle: 'SWYP API Docs',
      swaggerOptions: {
        persistAuthorization: true,
        docExpansion: 'list',
        filter: true,
        displayRequestDuration: true,
        defaultModelsExpandDepth: 2,
      },
    },
  );
}
