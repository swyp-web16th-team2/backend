import { createHash, timingSafeEqual } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import {
  ErrorDetailDto,
  ErrorResponseDto,
} from './common/swagger/error-response.dto.js';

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

## 1. 기본 규칙 & 인증 쿠키 (\`swyp_session\`)

- **전역 경로 접두사**: 모든 API는 \`/api\` 아래에 마운트됩니다. (예외: 헬스 프로브 \`GET /\`, \`GET /health\`)
- **인증 쿠키 전송 필수 옵션**:
  - \`fetch\`: \`credentials: 'include'\`
  - \`axios\`: \`withCredentials: true\`
- **쿠키 속성**:
  - 이름: \`swyp_session\`
  - 속성: \`HttpOnly\`, \`Path=/api\`, \`SameSite=Lax\`(환경 변수 \`SESSION_COOKIE_SAME_SITE\`로 \`lax\` / \`strict\` / \`none\` 설정 가능), 운영 환경 및 \`SameSite=None\`일 때 \`Secure\` 자동 적용
  - 수명: 마지막 사용 기준 슬라이딩 7일 갱신(최초 발급일로부터 최대 30일 절대 만료)
  - \`HttpOnly\`이므로 \`document.cookie\`로는 읽을 수 없습니다. 새로고침·초기 진입 시 \`GET /api/me\`를 호출해 로그인 여부와 현재 모임 상태를 확인하세요.
- **CORS 허용 출처**: \`CORS_ORIGINS\` 환경 변수 목록에 포함된 Origin만 브라우저 요청이 허용됩니다(로컬 기본값: \`http://localhost:3000\`, \`http://localhost:5173\`, \`credentials: true\`).

---

## 2. 공통 에러 응답 포맷 & 5xx 마스킹 정책

\`GET /health\`의 503 프로브 응답을 제외한 **모든 백엔드 HTTP 에러(4xx/5xx)** 는 아래 JSON 형식으로 반환됩니다.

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

- **\`code\`**: 프론트엔드 \`switch\` 분기용 기계 판독 코드(\`UPPER_SNAKE_CASE\`)
- **\`message\`**: 사용자에게 토스트·안내 문구로 바로 노출할 수 있는 한국어 메시지
- **\`details\`**: **Zod 기반 400 \`VALIDATION_ERROR\`에서만** 포함되는 필드별 오류 배열입니다. 그 외 에러에서는 \`details\` 키 자체가 생략됩니다. 경로 파라미터·루트 레벨 오류는 \`field: "_root"\`로 내려갑니다.
- **5xx 마스킹 정책**: \`GET /health\`(503)를 제외한 모든 **5xx(\`500\`, \`502\`, \`503\`)** 응답은 HTTP 상태 코드만 유지하고, 보안상 내부 상세 코드/메시지를 숨기기 위해 응답 본문을 항상 아래 고정값으로 통일합니다.
  \`\`\`json
  {
    "code": "INTERNAL_SERVER_ERROR",
    "message": "일시적인 오류가 발생했습니다."
  }
  \`\`\`

### 전체 에러 코드 일람표

| HTTP | \`code\` | 발생 조건 | 프론트엔드 권장 처리 |
|---|---|---|---|
| 400 | \`VALIDATION_ERROR\` | Zod 요청 본문·\`roomId\` UUID 검증 실패, 또는 파일 누락·지원하지 않는 이미지 포맷 | \`details\`가 있으면 필드별 인라인 오류 표시, 없으면 \`message\` 토스트 노출 |
| 400 | \`BAD_REQUEST\` | JSON 문법 오류(잘못된 요청 본문 파싱 실패) 등 | 요청 직렬화 확인 및 사용자 재시도 안내 |
| 401 | \`UNAUTHENTICATED\` | \`swyp_session\` 쿠키 누락·만료·폐기됨(응답 \`Set-Cookie\`로 쿠키 자동 삭제) | 재시도 루프 중단 후 해당 모임 공간의 재입장/생성 화면으로 이동 |
| 401 | \`INVALID_PIN\` | PIN 불일치 또는 공간에 존재하지 않는 \`profileId\` | "PIN을 다시 확인해 주세요" 안내(보안상 프로필 존재 여부는 구분하지 않음) |
| 401 | \`KAKAO_WEBHOOK_UNAUTHORIZED\` | 카카오 웹훅 \`Authorization: KakaoAK ...\` 검증 실패 | 서버 간 연동 키(\`KAKAO_ADMIN_KEY\`) 확인 |
| 403 | \`SPACE_ACCESS_DENIED\` | 현재 \`swyp_session\`이 요청한 \`:roomId\` 공간 소속이 아님 | 해당 공간 재입장/참가 화면으로 안내 |
| 404 | \`SPACE_NOT_FOUND\` | 존재하지 않는 \`roomId\` 모임 공간 | 유효하지 않은 초대 링크 안내 화면 표시 |
| 404 | \`MEETING_NOT_FOUND\` | 해당 공간에 최신 모임 회차 없음 | 잘못된 공간/모임 안내 화면 표시 |
| 409 | \`SPACE_FULL\` | 모임 공간 정원 8명 초과로 신규 참가 불가 | 정원 마감 안내 후 기존 모임원이면 PIN 재입장 탭 유도 |
| 409 | \`NICKNAME_TAKEN\` | 동일 모임 공간 내 닉네임 중복 | 다른 닉네임 입력 유도 |
| 409 | \`MEETING_JOIN_CLOSED\` | \`VOTE_CLOSED\` 이후 상태로 신규 모임원 참가 불가 | 신규 참가 불가 안내 후 기존 모임원 PIN 재입장 유도 |
| 409 | \`MEETING_INPUT_CLOSED\` | \`COLLECTING\` 상태가 아니어서 출발지·취향·장소 제안 수정 불가 | 최신 상태(\`GET /api/me\`) 다시 조회해 읽기 전용/투표 화면으로 전환 |
| 409 | \`MEETING_SHARE_CLOSED\` | \`VOTE_CLOSED\` 이후 상태로 초대 공유 기록 불가 | 최신 상태(\`GET /api/me\`) 다시 조회해 현재 단계 화면으로 전환 |
| 413 | \`PAYLOAD_TOO_LARGE\` | 프로필 이미지 업로드 크기 5MB 초과 | 5MB 이하 이미지 선택 안내 또는 클라이언트 리사이징 |
| 429 | \`PIN_ATTEMPTS_EXCEEDED\` | 동일 프로필 PIN 5회 연속 실패로 60초 잠금 | \`Retry-After\` 헤더(있을 시) 또는 60초 대기 안내 후 재입력 유도 |
| 429 | \`TOO_MANY_REQUESTS\` | IP 기준 분당 레이트 리밋 초과 | \`Retry-After\` 헤더(있을 시) 또는 잠시 대기 후 재시도 안내 |
| 500 / 502 / 503 | \`INTERNAL_SERVER_ERROR\` | 서버 예외, DB 오류, 스토리지 장애(502), 서버 설정 누락(503) | "일시적인 오류가 발생했습니다." 안내 및 재시도 버튼 제공 |

---

## 3. 통신 실패(네트워크·CORS·프록시·타임아웃) 상황별 응답 및 대응 가이드

실제 운영/브라우저 환경에서는 백엔드 \`ErrorResponseDto\` JSON 외의 통신 실패도 발생할 수 있습니다. 프론트엔드 공통 HTTP 클라이언트 인터셉터에서 아래 5가지 케이스를 반드시 구분해 처리하세요.

1. **HTTP 응답 자체가 없는 경우** (오프라인, DNS/서버 연결 실패, 클라이언트 타임아웃, **CORS Origin 미허용 차단**)
   - \`fetch\`: \`Promise\`가 \`TypeError\`로 reject 됩니다(\`response\` 객체 없음).
   - \`axios\`: \`err.response === undefined\` 이며 \`err.code\`가 \`'ERR_NETWORK'\` 또는 \`'ECONNABORTED'\`로 옵니다.
   - **주의**: \`err.response.data.code\`처럼 null 체크 없이 접근하면 런타임 크래시가 발생합니다. 반드시 \`err.response\` 존재 여부를 먼저 확인한 뒤 "네트워크 연결을 확인해 주세요" 등 오프라인/연결 오류 안내를 띄우세요.
2. **Ingress / 리버스 프록시 레벨 오류 (\`502\`, \`503\`, \`504\`, 프록시 \`413\`)**
   - 요청이 NestJS 애플리케이션에 도달하기 전 Nginx/Ingress에서 차단·타임아웃되면 백엔드 JSON 대신 **HTML 에러 페이지 또는 빈 본문**이 내려올 수 있습니다.
   - **대응**: \`!res.ok\` 분기에서 무조건 \`await res.json()\`을 호출하지 말고, \`Content-Type\`이 \`application/json\`인지 확인하거나 \`try { body = await res.json(); } catch { body = null; }\`로 파싱 실패를 방어하세요.
3. **외부 저장소(Supabase Storage) 업로드 실패·타임아웃 (\`10초\`)**
   - \`POST /api/uploads/profile-photo\`는 내부적으로 Supabase Storage에 10초 타임아웃으로 업로드합니다.
   - 업스트림 네트워크 오류·타임아웃·비정상 응답 시 백엔드가 **\`502 Bad Gateway\`**를 반환하며, 5xx 마스킹 정책에 따라 본문은 \`{ code: "INTERNAL_SERVER_ERROR", message: "일시적인 오류가 발생했습니다." }\`가 됩니다.
4. **레이트 리밋 & PIN 잠금 (\`429\`) 헤더 접근 주의**
   - 백엔드는 \`429\` 응답에 \`Retry-After\`(초), \`X-RateLimit-Limit\`, \`X-RateLimit-Remaining\` 헤더를 내려줍니다.
   - **중요**: 현재 CORS 설정에 \`Access-Control-Expose-Headers\`가 별도로 지정되어 있지 않으므로, **프론트엔드와 API가 서로 다른 출처(Cross-Origin)인 경우 브라우저 JS에서는 \`res.headers.get('Retry-After')\`가 \`null\`로 보일 수 있습니다.** (동일 출처/서브도메인 또는 프록시 경유 시에만 읽힘)
   - **대응**: \`Retry-After\` 값이 읽히면 남은 초를 카운트다운에 사용하고, \`null\`이면 기본 대기 시간(예: 60초) 또는 응답 \`message\` 안내로 폴백하세요.
5. **세션 만료 (\`401 UNAUTHENTICATED\`)**
   - Guard가 \`Set-Cookie\`로 \`swyp_session\` 쿠키를 즉시 만료·삭제합니다.
   - **대응**: 토큰 리프레시 엔드포인트가 없으므로 자동 재시도 루프를 돌지 말고, 즉시 전역 인증 상태를 비우고 해당 모임 공간의 재입장 화면(\`GET /api/spaces/:roomId/profiles\` + \`POST /api/spaces/:roomId/session\`)으로 이동하세요.

---

## 4. 화면별 권장 API 호출 순서

- **모임 개설**: (선택) \`POST /api/uploads/profile-photo\` → \`POST /api/spaces\` (세션 쿠키 발급) → 내 입력 저장 \`PUT /api/spaces/:roomId/my-input\` → 카카오톡 공유 연동
- **초대 링크 신규 참가**: \`GET /api/spaces/:roomId\`(초대장·정원·상태 확인) → (선택) \`POST /api/uploads/profile-photo\` → \`POST /api/spaces/:roomId/profiles\` (세션 쿠키 발급) → \`PUT /api/spaces/:roomId/my-input\`
- **기존 모임원 PIN 재입장**: \`GET /api/spaces/:roomId/profiles\`(프로필 목록 선택) → \`POST /api/spaces/:roomId/session\`(PIN 검증·세션 쿠키 재발급) → \`GET /api/spaces/:roomId/my-input\`
- **새로고침 / 앱 재진입 복원**: \`GET /api/me\` → \`200\`이면 프로필·공간·모임 상태(\`meeting.status\`, \`myInput\`)로 화면 복원, \`401\`이면 로그인 필요 상태 처리
- **지난 모임 히스토리**: \`GET /api/spaces/:roomId/history\` (최근 1년 이내 \`ENDED\` 모임)
- **로그아웃 / 프로필 전환**: \`DELETE /api/session\` (204) → 프로필 선택 화면 이동

---

## 5. 실시간 이벤트 (Socket.IO — 카카오톡 공유 완료 수신)

모임장이 카카오톡 공유를 완료하면 카카오 서버가 \`POST /api/webhooks/kakao-share\`를 호출하고, 백엔드가 구독 중인 프론트엔드 클라이언트에 Socket.IO 이벤트를 전파합니다.

- **연결**: Socket.IO 클라이언트(\`socket.io-client\`)로 API 서버 루트(\`path: '/socket.io'\`)에 연결합니다.
- **CORS 검증**: HTTP API와 동일하게 \`CORS_ORIGINS\` 허용 목록에 없는 브라우저 Origin은 WebSocket 업그레이드/연결 시 \`connect_error\`(\`Origin not allowed by CORS\`)로 차단됩니다.
- **구독 요청 (Client → Server)**:
  - 이벤트명: \`kakao:share:subscribe\`
  - 페이로드: \`roomId\` (UUID 문자열, 예: \`"550e8400-e29b-41d4-a716-446655440000"\`)
  - Ack 응답: 성공 시 \`{ "subscribed": true, "spaceId": "550e8400-e29b-41d4-a716-446655440000" }\`, UUID 형식이 아니면 \`{ "subscribed": false }\`
- **수신 이벤트 (Server → Client)**:
  - 이벤트명: \`kakao:share:success\`
  - 페이로드 예시:
    \`\`\`json
    {
      "spaceId": "550e8400-e29b-41d4-a716-446655440000",
      "meetingId": "660e8400-e29b-41d4-a716-446655440000",
      "sharedAt": "2026-12-07T06:00:00.000Z",
      "votingAutoStartAt": "2026-12-09T06:00:00.000Z",
      "chatType": "DirectChat"
    }
    \`\`\`
- **재연결 & 폴백 전략**:
  - 서버는 \`connectionStateRecovery\`(최대 120초)를 지원합니다.
  - 120초를 초과해 끊겼거나 모바일 웹뷰 백그라운드 복귀로 \`socket.recovered === false\`인 경우 \`kakao:share:subscribe\`를 다시 emit 하고, 필요 시 \`POST /api/spaces/:roomId/share\`로 서버에 기록된 \`sharedAt\`/\`votingAutoStartAt\` 상태를 동기화하세요.`;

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
      '모임 공간 생성, 초대장 조회, 신규 참가, PIN 재입장, 출발지·취향·장소 제안, 공유 기록, 히스토리 조회',
    )
    .addTag('Auth', '현재 세션 복원(/api/me) 및 로그아웃(/api/session)')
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
    .build();

  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    () =>
      SwaggerModule.createDocument(app, config, {
        extraModels: [ErrorResponseDto, ErrorDetailDto],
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
