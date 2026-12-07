# 인증 설계 및 구현 현황: 무로그인 프로필 + PIN 세션

> **[현행화 안내 (`SW2-131` 구현 완료 기준)]**  
> 아래 1~9절에는 `SW2-124` 최초 설계안 원문이 보존되어 있으며, **실제 구현으로 확정·변경된 사항**은 다음과 같습니다:
> - **PIN 해시**: `Argon2id` 대신 **`scrypt` + 프로필별 16바이트 random salt + `HMAC-SHA256(PIN_PEPPER)`** (`src/modules/auth/pin-hash.ts`)
> - **세션 만료**: **`7일` 슬라이딩 만료 + 최초 발급 시점 기준 `30일` 최대 상한** (`min(현재 + 7일, 최초 생성 + 30일)`)
> - **PIN 제한**: **IP 기준 분당 20회**(`TOO_MANY_REQUESTS`) + **공간·프로필(`roomId + profileId`) 기준 60초 내 5회 실패 시 60초 잠금**(`PIN_ATTEMPTS_EXCEEDED`)
> - **모임장 식별 & 스키마**: `Profile.role` 컬럼 대신 **`Space.ownerProfileId`**로 모임장을 식별하며, `scheduledAt`·`expectedMembers`·상태(`COLLECTING`~`ENDED`)는 **`Meeting`** 모델에 저장 (`prisma/schema.prisma`)
> - **API 경로 차이**:
>   - 내 프로필 수정: 초안 `PATCH /api/me/profile` → **실제 구현 `PATCH /api/me`**
>   - 모임 설정 수정: `PATCH /api/spaces/:roomId` 구현 완료 (모임장 아닐 시 `FORBIDDEN` 대신 **`403 HOST_ONLY_ACTION`**)
>   - 공개 프로필 목록 (`GET /api/spaces/:roomId/profiles`): `{ id, nickname, photoUrl, isHost, joinedAt }` 반환
>   - 로그아웃 (`DELETE /api/session`): 쿠키가 없거나 만료돼도 **`204 No Content`** 반환
>   - 프로필 사진 업로드 (`POST /api/uploads/profile-photo`): 서버 경유 업로드 후 공개 `photoUrl` 반환 방식 확정
>   - 쿠키 `SameSite`: 프론트 선개발 기간(`github.io` ↔ `duckdns.org`)에는 `SESSION_COOKIE_SAME_SITE=none`(Secure 강제)을 사용하며, 도메인 통합 후 `lax`로 복구 예정 (`infra/apps/backend/deployment.yaml`)
> - 정확한 최신 HTTP 계약은 `/api/docs` (Swagger)를 기준으로 확인하세요.

이 문서는 **SW2-124(비회원 링크 참여 인증 방식 설계)** 의 설계안입니다. Riido task의 원래 문구는 "게스트 토큰/초대코드 설계안과 보안 검토"였는데, 이후 팀에서 **로그인 없이 스페이스 안 프로필 + 4자리 PIN**으로 참여자를 식별하는 방향이 논의되어 그 기준으로 정리했습니다.

- **확정**: 이미 레포나 기획에 반영된 것.
- **제안**: 이 문서에서 정한 설계안.
- **결정 필요**: 구현 전에 팀이 정해야 하는 것(7절).

코드와 마이그레이션은 이 PR에 포함하지 않습니다. 구현은 이 문서를 확정한 뒤 별도 PR로 합니다.

## 0. 요약

- 로그인·회원가입 없이, **스페이스(모임) 안의 프로필**이 사용자 단위입니다. 스페이스 1개 안에서 **프로필 1개 = PIN 1개**입니다.
- 브라우저는 **`swyp_session` 세션 쿠키**로 "지금 이 브라우저가 어떤 프로필인지"를 서버에 증명합니다.
- 초대 링크의 **`roomId`(UUID)가 초대코드**, **세션 토큰이 게스트 토큰** 역할을 합니다. 별도의 짧은 초대코드를 두지 않습니다.
- 재입장은 **프로필 선택 + PIN**으로 하고, 신규 참가만 인원 제한(최대 8명)에 걸립니다.

## 1. 전제와 확정된 것

- **공통 기반(PR #23, SW2-130)**: 전역 `/api` prefix, `cookie-parser`, CORS `credentials: true`, 에러 응답 `{ code, message, details? }`가 이미 적용되어 있습니다. 세션 쿠키 이름은 **`swyp_session`** 을 전제로 합니다.
- **기획 확정(FEAT-001·002·003·013·023, SPEC-001·003)**: 모임장은 모임 정보 → 프로필(이름·사진·PIN) → 초대장 공유 순서로 진행하고, 초대받은 사람은 링크에서 모임 정보를 확인한 뒤 프로필(이름·사진·PIN)과 취향·위치를 등록합니다.
- **프론트 현재 값**: 닉네임 2~8자, PIN 숫자 4자리, 모임 인원 2~8명, 초대 링크 경로 `/frontend/space/invitation/:roomId`.
- **로그인·비밀번호·실명·계정 복구는 이번 범위에 없습니다.**

## 2. 인증 모델 (제안)

### 식별 단위

- **Space**: 모임 공간. 초대 링크의 `roomId`는 `Space.id`(UUID)입니다.
- **Profile**: 스페이스 안의 참여자. 닉네임·사진·`pinHash`·역할(`HOST`/`MEMBER`)을 가집니다.
- **Session**: 브라우저와 프로필의 연결. 서버(DB)에 저장하고, 쿠키에는 세션 토큰 원문만 둡니다.

모임장 여부는 계정이 아니라 **프로필의 역할**로 판단합니다(`Space.ownerProfileId` 또는 `Profile.role = HOST`). 모임장도 모임원과 같은 방식으로 프로필과 PIN을 가집니다.

### 흐름

1. **스페이스 생성(모임장)**: 모임 정보 입력 → 모임장 프로필(이름·사진·PIN) 등록 → 스페이스·프로필 저장 → 세션 발급 → 초대 링크 공유.
2. **참가(모임원)**: 초대 링크 열기 → 모임 정보 확인 → 프로필(이름·사진·PIN) 등록 → 인원 제한 확인 → 세션 발급.
3. **재입장**: 초대 링크 열기 → 프로필 선택 → PIN 검증 → 새 세션 발급. **인원이 꽉 차도 기존 프로필 재입장은 허용**하고, 새 프로필 생성만 막습니다.
4. **프로필 전환/로그아웃**: 현재 세션 삭제 후 프로필 선택 화면으로.

### 세션 방식

- **DB 세션(제안)**: `Session` 행을 만들고 쿠키에는 랜덤 토큰을 담습니다. 세션을 즉시 회수할 수 있고, 기기별로 따로 관리할 수 있습니다.
- 대안: 서명된 무상태 쿠키(JWT 등). 행이 늘지 않지만 회수·강제 만료가 어려워 이번엔 DB 세션을 권합니다.

## 3. 보안 검토

### PIN

- 4자리 PIN은 경우의 수가 10,000개뿐이라 **그 자체로는 약한 비밀번호**입니다. 해시 알고리즘보다 **시도 횟수 제한**이 핵심 통제입니다.
- 저장은 평문 금지. **Argon2id(또는 bcrypt) + 프로필별 salt + 서버 공통 pepper(환경 변수)** 를 제안합니다. 4자리라 오프라인 대입에는 근본적으로 약하므로, 해시는 DB 유출 시 피해를 줄이는 보조 수단으로 봅니다.
- **시도 제한(제안)**: 프로필 단위로 연속 실패 횟수를 세고(예: 5회), 초과 시 일정 시간(예: 1분) 잠급니다. IP·스페이스 단위 제한도 함께 둡니다. 응답은 "PIN이 틀렸다"로 통일하고, 프로필 존재 여부를 흘리지 않습니다.
- PIN 확인은 **항상 서버에서** 합니다. PIN이나 `pinHash`를 응답에 절대 넣지 않습니다.

### 세션 토큰과 쿠키

- 토큰은 **256비트 이상 랜덤**(`crypto.randomBytes(32)` → base64url)을 제안합니다. 추측으로 맞출 수 없어야 합니다.
- DB에는 **토큰 해시(SHA-256)** 만 저장하고, 쿠키에는 원문을 담습니다. DB가 유출돼도 세션을 바로 재사용할 수 없게 합니다.
- 쿠키 속성(제안):
  - `HttpOnly` — JS에서 읽지 못하게.
  - `Secure` — 운영(HTTPS)에서 필수.
  - `SameSite=Lax` — 카카오톡·외부 링크로 들어오는 흐름을 고려한 기본값. 프론트 도메인 구입 시 `CNAME`으로 API 서브도메인(`api.<도메인>`)을 연결해 같은 상위 도메인으로 구성하기로 했으므로 `SameSite=Lax`를 사용합니다.
  - `Path=/api` — API 요청에만 실어 보냅니다.
- 세션 만료: 절대 만료 + 마지막 사용 기준 갱신(sliding) 중 하나를 정합니다(7절). 만료된 세션은 401로 응답하고 쿠키를 지웁니다.

### CSRF

- `SameSite` 쿠키와 CORS 허용 목록으로 기본 방어를 합니다.
- 상태를 바꾸는 요청은 **`Origin` 헤더 검증**을 추가하는 것을 제안합니다. 필요하면 JSON + 커스텀 헤더 요구로 폼 기반 cross-site 요청을 막습니다.

### 초대 링크

- `roomId`는 **추측 불가능한 UUID**로 둡니다. 짧은 숫자 코드는 쓰지 않습니다.
- 링크를 가진 사람은 참가할 수 있는 것이 설계 의도입니다. 링크가 유출되면 인원 제한까지 참가할 수 있으므로, 필요하면 **링크 회전·만료**를 추가합니다(7절, 이번 범위에서는 제외 제안).
- 초대장 정보 조회(`GET /api/spaces/:roomId`)는 **공개**로 두되, 모임명·모임장 닉네임·일정·인원 수까지만 노출합니다.

### 인원 제한(최대 8명)

- **신규 프로필 생성**에서만 검사합니다. 재입장은 검사하지 않습니다.
- 동시 참가로 8명을 넘지 않도록 **트랜잭션 안에서 인원을 확인**하고, 경합이 있으면 스페이스 행 잠금 또는 유니크 제약으로 막습니다(구현 시 확정).
- 초대장 정보의 "n명 참여"는 모임장이 설정한 예상 인원을 우선 노출하는 기획과 맞춥니다(현재 인원과 다를 수 있음).

### 개인정보

- 프로필 사진은 **Supabase Storage**를 사용합니다. 버킷 구성·업로드 방식(서버 경유 업로드 vs signed upload URL)·파일 크기·형식 제한 등 세부는 구현 시 확정하며, DB(`photoUrl`)와 응답 DTO에는 URL만 저장·반환합니다.
- PIN 재설정·모임장 권한 이관·모임원 내보내기·스페이스 삭제는 **P2**로 이번 범위에 없습니다.

## 4. 데이터 모델 초안 (제안)

구현 PR에서 확정합니다. 아래는 모양을 맞추기 위한 초안입니다.

```prisma
enum SpaceRole {
  HOST
  MEMBER
}

model Space {
  id             String    @id @default(uuid()) @db.Uuid
  name           String
  schedule       DateTime
  expectedMembers Int
  ownerProfileId String?   @unique @db.Uuid
  createdAt      DateTime  @default(now())
  profiles       Profile[]
}

model Profile {
  id        String    @id @default(uuid()) @db.Uuid
  spaceId   String    @db.Uuid
  nickname  String
  photoUrl  String?
  pinHash   String
  role      SpaceRole @default(MEMBER)
  createdAt DateTime  @default(now())
  space     Space     @relation(fields: [spaceId], references: [id])
  sessions  Session[]

  @@unique([spaceId, nickname])
}

model Session {
  id         String   @id @default(uuid()) @db.Uuid
  tokenHash  String   @unique
  profileId  String   @db.Uuid
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  lastSeenAt DateTime?
  profile    Profile  @relation(fields: [profileId], references: [id])
}
```

- 테이블·컬럼 이름은 아키텍처 규칙대로 snake_case 매핑(`@@map`, `@map`)을 붙입니다.
- 닉네임을 스페이스 안에서 유일하게 둘지(프로필 선택 화면에서 구분하기 쉬움)는 7절에서 정합니다.
- 세션은 프로필당 여러 개(여러 브라우저)를 허용하는 것을 제안합니다.

## 5. API 초안 (제안)

| 메서드 | 경로 | 인증 | 하는 일 |
|---|---|---|---|
| `POST` | `/api/spaces` | 불필요 | 스페이스 + 모임장 프로필 생성, 세션 발급 |
| `GET` | `/api/spaces/:roomId` | 불필요 | 초대장 정보(모임명·모임장 닉네임·일정·인원 수) |
| `GET` | `/api/spaces/:roomId/profiles` | 불필요 | 재입장용 프로필 목록(닉네임·사진만) |
| `POST` | `/api/spaces/:roomId/profiles` | 불필요 | 참가(프로필·PIN 등록), 인원 제한 검사, 세션 발급 |
| `POST` | `/api/spaces/:roomId/session` | 불필요 | 재입장(프로필 선택 + PIN 검증), 세션 발급 |
| `GET` | `/api/me` | 세션 | 현재 프로필 |
| `PATCH` | `/api/me/profile` | 세션 | 내 이름·사진 수정 |
| `DELETE` | `/api/session` | 세션 | 로그아웃(세션 삭제) |
| `PATCH` | `/api/spaces/:roomId` | 세션(모임장) | 모임명·모임 날짜 수정(후속) |

- 응답 DTO는 엔티티를 펼치지 않고 필드를 직접 적습니다. `pinHash`·`tokenHash`는 어떤 응답에도 넣지 않습니다.

## 6. 오류 응답 (제안)

기존 규약(`{ code, message, details? }`)을 그대로 씁니다.

| 상황 | HTTP | code |
|---|---|---|
| 세션 없음·만료 | 401 | `UNAUTHENTICATED` |
| 모임장 권한 아님 | 403 | `HOST_ONLY_ACTION` *(초안 당시 `FORBIDDEN`)* |
| 없는 스페이스 | 404 | `SPACE_NOT_FOUND` |
| 인원 초과 | 409 | `SPACE_FULL` |
| 닉네임 중복(유일하게 둘 경우) | 409 | `NICKNAME_TAKEN` |
| PIN 시도 초과 | 429 | `PIN_ATTEMPTS_EXCEEDED` |
| 입력 검증 실패 | 400 | `VALIDATION_ERROR`(기존) |

## 7. 결정 현황 (구현 전)

### 합의된 항목

| 항목 | 결정 내용 | 비고 |
|---|---|---|
| 프론트·API 도메인 | **같은 상위 도메인** (`SameSite=Lax`) | 프론트 도메인 구입 시 `CNAME`으로 API 서브도메인 연결. 도메인 확정 후 `infra` Ingress/TLS·`CORS_ORIGINS` 반영 필요 |
| 프로필 사진 저장 | **Supabase Storage** 사용 | 버킷·업로드 방식(서버 업로드 vs signed URL)·제한 규격 등 세부는 구현 시 확정 |

### 제안안 (문서 기준 확정·수치 확인)

| 항목 | 선택지 | 이 문서의 제안 |
|---|---|---|
| PIN 해시 | Argon2id / bcrypt / scrypt | **확정**: `scrypt` + 16바이트 salt + `HMAC-SHA256` pepper *(초안 당시 Argon2id)* |
| 세션 만료 | 절대 만료 / sliding | **확정**: 7일 슬라이딩 · 최초 생성 후 30일 상한 *(초안 당시 절대 7일)* |
| 닉네임 유일 | 스페이스 내 유일 / 중복 허용 | 스페이스 내 유일 |
| 다중 기기 세션 | 허용 / 1개만 | 허용 |
| 초대 링크 만료·회전 | 없음 / 만료·회전 | 이번 범위 제외 |
| PIN 재설정·모임장 이관 | 포함 / P2 | P2 (이번 범위 제외) |

## 8. 구현 순서 (참고)

1. Prisma 모델 + 마이그레이션(`Space`, `Profile`, `Session`).
2. PIN 해시·검증, 세션 토큰 발급·검증, 세션 가드.
3. 생성·참가·재입장 API와 `swyp_session` 쿠키 설정.
4. 프론트 연동(초대장·프로필·재입장).
5. PIN 시도 제한과 Origin 검증.

## 9. 이 문서의 범위

- 설계 문서만 추가합니다. 코드·`prisma/schema.prisma`·마이그레이션은 바꾸지 않습니다.
- 근거: 공통 기반 PR #23(SW2-130), 기획 확정 FEAT-001·002·003·013·023 / SPEC-001·003, 프론트의 현재 입력 규칙(닉네임 2~8자, PIN 4자리, 인원 2~8명, 초대 경로).
- 확인하지 못한 것: 실제 세션 TTL·시도 제한 수치, Supabase Storage 업로드 세부 방식, 도메인 확정 후 `infra` 반영 값은 구현 전·구현 시점에 확정합니다(7절).
