# 백엔드 아키텍처

이 문서는 **초안**입니다. 구조와 규칙은 정했고, PRD·ERD가 나와야 정해지는 것은 "열린 결정"(4절)으로 남겼습니다. 결정이 나면 이 문서를 고치는 PR로 확정합니다. 설명 중 "지금 있음"은 이 레포에 이미 있는 것이고, 나머지는 기능을 만들면서 생길 구조입니다.

## 1. 큰 틀

- NestJS **모듈형 모놀리스**입니다. 서버는 하나이고 기능별로 모듈을 나눕니다. 팀이 3명이라 서비스를 쪼개는 비용이 이득보다 큽니다.
- DB는 Supabase Postgres(Prisma로 접속), 캐시는 Redis(홈서버 k3s, 저장 없음)입니다. 배포는 `main` 병합으로 자동입니다([README](../README.md), [마이그레이션 가이드](migrations.md)).

## 2. 폴더 구조

현재 실제 구현 구조는 아래와 같습니다(기능 모듈은 구현되면서 `src/modules/`에 추가되었고, `db`·`redis`·`health`는 `src/` 바로 아래에 있습니다).

```
src/
  main.ts, app.module.ts
  setup-app.ts, swagger.ts, env.ts, cors.ts, cors-io.adapter.ts
  db/                PrismaService · DatabaseHealth · @Transactional() 설정
  redis/             RedisService · RedisModule
  health/            GET /health 프로브
  common/            공통 예외·필터·가드(RateLimitGuard)·Swagger·파이프·검증 유틸
  modules/
    auth/            세션 쿠키 인증(/api/me, /api/session) · 프로필 수정
    space/           모임 공간 · 초대장 · 랜덤 닉네임 · 입력 저장 · 설정 · 공유 · 히스토리
    place/           카카오 로컬 키워드 장소 검색 프록시(/api/places/search)
    upload/          프로필 사진 업로드(Supabase Storage)
    webhook/         카카오톡 공유 웹훅 및 Socket.IO 게이트웨이
  generated/prisma/  Prisma가 만든 클라이언트(git에 올리지 않음)
```

- 향후 추가 모듈 후보: `congestion`(혼잡도 수집·조회), 추천/투표/모임 종료 기능.
- 폴더는 **기능을 만들 때 만듭니다.** 빈 폴더를 미리 만들지 않습니다.
- `src/db`, `src/redis`, `src/health`를 `infra/`·`modules/health`로 옮기는 구조 정리는 선택 과제로 남겨 둡니다(현재 동작 기준은 위 트리입니다).

## 3. 계층과 규칙

```
Controller → Service → Repository → PrismaService(infra/db)
```

| 계층 | 하는 일 | 하지 않는 일 |
|---|---|---|
| Controller | 요청을 받고 요청 DTO로 검증, Service 호출, **엔티티를 응답 DTO로 바꿔** 응답 | 업무 규칙, DB 접근, 엔티티를 그대로 응답으로 내보내기 |
| Service | 업무 규칙, 여러 Repository 조합, 트랜잭션 경계. 엔티티만 다룸 | `PrismaService`나 Prisma 타입·클라이언트를 직접 쓰기 |
| Repository | 한 모델(묶음)의 조회·저장·삭제. **Prisma를 쓰는 유일한 곳**. Prisma 결과를 엔티티로 바꿔 반환 | 업무 규칙 |

- **Service는 Prisma를 직접 부르지 않습니다.** 서비스가 DB 라이브러리에 묶이지 않고, 단위 테스트에서 Repository만 흉내 내면 됩니다.
- Repository는 기능(모델 묶음)마다 하나씩 만들고, 모든 Repository가 상속하는 공통 베이스 클래스는 만들지 않습니다(처음에는 중복이 낫습니다).
- **Prisma 타입은 Repository 밖으로 나가지 않습니다.** Repository는 Prisma가 돌려준 결과를 이 모듈이 정한 엔티티 타입(`<기능>.entity.ts`)으로 바꿔서 반환합니다. 변환 함수는 Repository 파일 안에 두고, 모델마다 몇 줄입니다. 엔티티는 평범한 TypeScript 타입이고, 업무 메서드가 있는 클래스로는 키우지 않습니다(필요해지는 모듈에서만 올립니다).
- Prisma가 주는 `Date`, `Decimal`, enum 같은 타입은 Repository에서 엔티티가 정한 타입(문자열, 숫자, 문자열 유니온 등)으로 바꿉니다. 조회에 `include`를 쓰면 반환 타입이 Prisma 전용 타입이 되므로, 바꾼 결과에 `SpaceWithMembers` 같은 이름을 붙여 엔티티 파일에 둡니다.
- Prisma를 가져와도 되는 곳은 Repository(`*.repository.ts`), `db` 폴더(지금은 `src/db`, 옮긴 뒤에는 `infra/db`), 테스트, 생성된 클라이언트뿐입니다. `generated/prisma`, `@prisma/client`, `@prisma/adapter-pg`(하위 경로 포함), `PrismaService`를 그 밖에서 가져오면 oxlint(`.oxlintrc.json`의 `no-restricted-imports`)가 막고, `require`는 `no-require-imports`가 막습니다. oxlint가 못 보는 `import('...')` 타입 쿼리 같은 경우는 CI 단계 "Repository 밖에서 Prisma를 가리키지 않는지 확인"이 막습니다. 이 단계는 문법을 따지지 않고 `generated/prisma`, `@prisma/`, `prisma.service`라는 문자열이 허용된 파일 밖에 나오면 실패시키므로, 주석에도 이 문자열을 쓰지 않습니다. 린트로 못 막는 것은 두 가지이고 리뷰에서 확인합니다. (1) Repository가 Prisma 타입을 자기 반환 타입으로 내보내 Service가 받아 쓰는 경우, (2) 파일 이름만 `.repository.ts`로 붙여 규칙을 피하는 경우.
- **API 응답은 엔티티와 별개인 응답 DTO**입니다. Controller가 엔티티를 응답 DTO로 바꿔 내보내므로, DB 컬럼 이름과 내부 컬럼(비밀번호 해시, 내부 관리용 값)이 응답에 새지 않고, DB 구조가 바뀌어도 API 모양은 그대로입니다. 엔티티를 응답 DTO 타입으로 겸용하지 않습니다. **응답 DTO는 필드를 하나씩 직접 적어서 만듭니다.** `{ ...entity }`나 `Object.assign`처럼 엔티티를 펼쳐 넣으면 안 됩니다. TypeScript 타입은 실행할 때 필드를 지우지 않아서, 펼쳐 넣으면 비밀번호 해시 같은 내부 필드가 실제 JSON에 그대로 나갑니다. 중첩된 객체와 배열 안의 항목도 같은 규칙입니다.
- 모듈끼리는 **Service(공개 메서드)로만** 부릅니다. 다른 모듈의 Repository나 테이블을 직접 건드리지 않는 것이 원칙입니다. *(현행 예외: `auth` 모듈의 `SessionRepository`는 매 보호 요청에서 `GET /api/me` 복원을 위해 `Profile`·`Space`·`Meeting`·`MeetingParticipantInput`을 함께 조회하고, `SpaceSettingsRepository`·`SpaceMyInputRepository` 등 일부 공간 하위 기능은 `space` 모듈 내부에서 `Space`/`Meeting` 테이블을 조인·잠금합니다.)*
- **트랜잭션은 `@Transactional()` 데코레이터로 합니다**(Spring과 같은 방식, 2026-11-13 결정). Service 메서드에 `@nestjs-cls/transactional`의 `@Transactional()`을 붙이면, 그 메서드 안에서 부른 모든 Repository가 같은 트랜잭션을 쓰고 예외가 나면 모두 롤백됩니다. Repository는 `PrismaService`를 직접 쓰지 않고 주입받은 `TransactionHost`의 `tx`로 쿼리합니다(진행 중인 트랜잭션이 있으면 그것, 없으면 기본 클라이언트). `TransactionHost`는 `@Inject(TransactionHost)`로 명시해서 주입합니다. `type` 별칭으로 받으면 NestJS가 주입 대상을 찾지 못합니다.
  - 쓰기가 둘 이상인 Service 메서드에는 `@Transactional()`을 **반드시** 붙입니다. 빼먹으면 에러 없이 트랜잭션 없이 실행되고, 중간에 실패해도 먼저 쓴 행이 그대로 남습니다(시험에서 확인). 린트로 못 막으니 리뷰에서 확인합니다.
  - 한 Repository 메서드 안의 중첩 쓰기(`create`에 관계된 행을 같이 넣는 것)는 Prisma가 이미 하나의 트랜잭션으로 처리하므로 데코레이터가 필요 없습니다.
  - 안쪽 `@Transactional()`은 기본으로 바깥 트랜잭션에 합류하고, 안쪽 예외가 바깥 `@Transactional()` 경계까지 **전파되면** 바깥까지 롤백됩니다. 예외를 `catch`하고 정상 종료했을 때의 결과는 **예외 종류에 따라 다릅니다.**
    - **애플리케이션 예외**(코드가 던진 에러)를 잡으면 롤백되지 않고, 안쪽이 실패하기 전에 쓴 행까지 함께 커밋됩니다.
    - **DB 오류**(유니크 위반, `NOT NULL` 위반 등)를 잡으면 Postgres가 그 트랜잭션을 이미 중단시켜서, 이후 쿼리가 실패하거나 끝에 전체가 롤백됩니다. 그런데 바깥 메서드는 에러 없이 정상 반환하므로 호출자는 성공으로 오인할 수 있습니다.
    - 그래서 트랜잭션 안에서 예외를 잡는 일은 피합니다. 일부만 성공해도 되는 경우가 아니면 잡지 말고 전파합니다. 특히 **DB 오류는 트랜잭션 안에서 잡아서 처리하지 않습니다.** 중복 입력처럼 충돌이 예상되는 쓰기는 에러를 받지 말고, `ON CONFLICT DO NOTHING`이나 `createMany`의 `skipDuplicates`처럼 DB가 충돌을 에러로 만들지 않는 방식으로 Repository에서 처리합니다. `upsert`는 동시 요청에서 충돌 에러가 날 수 있는 경우가 있어, 쓰기 전에 그 동작을 확인합니다. 부가 작업의 실패를 잡아 넘기고 싶으면 그 작업을 `Propagation.RequiresNew`로 분리합니다. `RequiresNew`는 **독립적으로 커밋**되므로, 바깥 트랜잭션이 나중에 롤백돼도 그 쓰기는 남습니다. 본 작업이 성공했다는 전제로 남기는 기록에는 쓰지 말고, 바깥이 커밋된 뒤에 하는 후속 처리로 둡니다. (확인 범위: 애플리케이션 예외 쪽은 우리 시험으로, DB 오류 쪽은 코드 리뷰어(codex)의 재현으로 확인했습니다. 충돌을 피하는 방식들의 실제 동작은 첫 구현 때 확인합니다.)
  - 트랜잭션 안에서는 외부 API를 부르지 않습니다(연결과 잠금을 잡고 기다리게 됨). Prisma 대화형 트랜잭션의 기본 제한 시간은 5초입니다. "한 사람이 한 번" 같은 중복은 트랜잭션이 아니라 DB 유니크 제약으로 막고, 충돌 처리는 위처럼 에러를 잡지 않는 방식으로 합니다.
  - **시험 결과**(2026-11-13, 임시 폴더, Nest 12.4·Prisma 7.10.1·`adapter-pg` / 2026-11-27, 실제 HTTP 요청 e2e 보강): 로컬 Postgres에서 롤백, 커밋, 안쪽 실패 시 바깥 롤백, `this.`로 부른 메서드에도 적용, `RequiresNew`, `Nested` savepoint 부분 롤백, 같은 연결 사용, 동시 요청 분리가 모두 통과했고, `test/foundation.e2e-spec.ts`에서 실제 HTTP 요청 안에서의 동작(동일 `xid`, 예외 롤백 `aborted`, 중첩 `Required` 합류, `Nested` savepoint 부분 롤백, 동시 요청 분리)도 검증했습니다. 운영 Transaction pooler(6543)에서는 같은 연결 사용과 동시 20개 분리를 확인했고, 롤백은 테이블이 필요해서 로컬로 확인했습니다. 시험하지 않은 것: 쓰기 제한 시간과의 상호작용.
  - 라이브러리(`nestjs-cls`, `@nestjs-cls/transactional`, `@nestjs-cls/transactional-adapter-prisma`)는 `src/db/db.module.ts`에 설치·연결되어 있습니다(`sqlFlavor: 'postgresql'`).
- **쓰기에 제한 시간을 걸 때**의 주의는 `PrismaService`의 주석에 있습니다(클라이언트 쪽 시간 초과가 쓰기 중복을 만들 수 있음).

## 4. 결정 현황 및 열린 결정

| 항목 | 상태 / 선택지 | 비고 |
|---|---|---|
| 인증 | **확정·구현 완료**: 무로그인 스페이스 프로필 + 4자리 PIN, `swyp_session` 세션 쿠키([auth.md](auth.md)) | `auth`·`space` 모듈 적용 완료 |
| 실시간성 | **확정(공유 이벤트)**: 카카오 공유 웹훅 → Socket.IO(`KakaoShareGateway`, Redis Pub/Sub) / 추천·투표 갱신은 미정 | `src/modules/webhook/` 적용 완료 |
| 접속 표시 | **확정**: Socket.IO 경로 `/api/socket.io`에서 `space:presence:subscribe` → `space:presence:updated`로 접속 중인 프로필 ID 전체를 전달. 서버 메모리의 연결 기준이라 backend 복제본을 2개 이상으로 늘리면 Socket.IO Redis 어댑터가 필요 | `src/modules/space/space-presence.gateway.ts` |
| 요청 검증·직렬화 | **확정·구현 완료**: 순수 `Zod` + `ZodValidationPipe`, 응답 DTO 명시 매핑 | `src/common/pipes/zod-validation.pipe.ts` |
| API 형식 | **확정·구현 완료**: 전역 `/api` prefix, `{ code, message, details? }` 에러 + 5xx 마스킹 (외부 API 장애 `EXTERNAL_API_UNAVAILABLE`만 예외로 코드 전달) | `src/setup-app.ts`, `src/common/filters/http-exception.filter.ts` (`/`, `/health` 제외) |
| 혼잡도 수집 | 열린 결정: 서울시 API 주기적 저장 vs 요청 시 Redis 캐시 | `REQ-005` 구현 시 확정 |
| 좌표 계산 | 열린 결정: 위도·경도 컬럼 계산 vs PostGIS(`$queryRaw`) | 추천/중간지점 알고리즘 구현 시 확정 |

## 5. DB 규칙(제안)

- Prisma 모델 이름은 단수 파스칼 케이스(`Space`), 테이블·컬럼 이름은 snake_case(`@@map("space")`, `@map("created_at")`)로 맞춥니다. 복수형 여부는 첫 모델을 만들 때 한 번 정하고 그대로 씁니다.
- 모든 변경은 마이그레이션 PR로만 합니다. Supabase 대시보드나 MCP로 스키마를 직접 바꾸지 않습니다([가이드](migrations.md)).
- 운영 DB는 Data API를 끄고 서버(Prisma)로만 접근합니다.
- 운영 Supabase 프로젝트는 만들 때 "자동 RLS"를 켜서 `ensure_rls` 이벤트 트리거가 있고, 임시 테이블에서 실제로 RLS가 켜지는 것을 확인했습니다(2026-11-13). **이건 Supabase 프로젝트 설정이지 이 레포가 보장하는 것이 아닙니다.** 로컬 Postgres와 CI의 Postgres에는 없고, 프로젝트를 새로 만들면 다시 켜야 합니다. 그래서 RLS가 필요한 테이블은 이 설정에 기대지 말고 마이그레이션 SQL에 `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`를 직접 적는 것을 원칙으로 합니다(Prisma 스키마로는 표현할 수 없어 `--create-only`로 SQL을 고칩니다. [가이드 2절](migrations.md)).

## 6. 테스트 방침

- **Service 단위 테스트**: Repository를 흉내 내서 업무 규칙만 확인합니다. DB 없이 빠르게 돕니다.
- **응답 모양 테스트**: 기능마다 e2e에서 응답이 의도한 필드만 가지는지 확인합니다(정확히 일치하는지 비교). 중첩 객체와 배열 항목까지 포함하고, 필드를 하나 더 내보내거나 빠뜨리면 실패합니다. 테스트 데이터에는 내부 컬럼에 값을 넣어 두고, 그 값이 응답에 없는지 함께 확인합니다.
- **Repository는 실제 DB로** e2e에서 확인합니다(로컬·CI의 Postgres). 흉내 낸 DB로는 쿼리 실수를 못 잡습니다.
- 운영 DB에 쓰는 테스트는 만들지 않습니다. 기능별 e2e 쓰기 테스트는 로컬 DB 주소(`localhost`/`127.0.0.1`)일 때만 돌게 막습니다(SW2-69에서 정한 방식). *(예외: `test/foundation.e2e-spec.ts`의 savepoint 테스트는 `DATABASE_URL`이 존재하면 임시 테이블을 생성해 트랜잭션 롤백을 검증합니다. 애플리케이션 테이블은 건드리지 않습니다.)*
