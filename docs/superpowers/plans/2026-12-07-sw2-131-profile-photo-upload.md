# SW2-131 프로필 사진 업로드 API (`POST /api/uploads/profile-photo`) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 비로그인 상태에서도 모임 생성·초대 입장 전 프로필 이미지(`JPEG`/`PNG`/`WebP`, 최대 5MB)를 업로드해 Supabase Storage 공개 URL(`{ photoUrl }`)을 발급받는 `POST /api/uploads/profile-photo` API와 단위·E2E 테스트, 배포 환경 구성을 구현한다.

**Architecture:** `UploadModule`(`UploadController`, `SupabaseStorageService`, `image-magic-bytes.ts`, `dto/upload-profile-photo.response.dto.ts`)을 추가해 `AppModule`에 연결한다. `@nestjs/platform-express` 내장 `multer`(`FileInterceptor`)로 `multipart/form-data` 단일 파일을 받고, `RateLimitGuard`가 인터셉터보다 먼저 실행돼 IP당 분당 10회를 초과하면 버퍼링 전에 차단한다. 실제 파일 형식은 매직바이트로 판별하고, Node 내장 `fetch`로 Supabase Storage REST API에 업로드한다.

**Tech Stack:** NestJS 12 (`@nestjs/platform-express` 내장 `multer`), TypeScript, `@nestjs/swagger`, Node 22 `fetch`, Vitest, Supertest.

**Spec:** [2026-12-07-sw2-131-profile-photo-upload-design.md](file:///Users/purplemac5/PJ/swyp/backend/docs/superpowers/specs/2026-12-07-sw2-131-profile-photo-upload-design.md)

## Global Constraints

- 새 npm 의존성을 추가하지 않는다(`multer`는 `@nestjs/platform-express` 내장, HTTP 호출은 Node 22 `fetch` 사용).
- `generated/prisma`, `@prisma/`, `prisma.service` 문자열을 허용된 파일 밖에 넣지 않는다.
- `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY` 미설정 시에도 앱 부팅·`/health`는 정상 유지하고 업로드 호출 시에만 `503 STORAGE_NOT_CONFIGURED`로 fail-closed 한다.
- 로그·응답·에러 메시지에 `SUPABASE_SERVICE_ROLE_KEY`를 절대 노출하지 않는다.
- 업로드 응답 DTO는 `{ photoUrl }`만 명시 매핑한다.

## Review Focus

- `Content-Type`을 `image/png`로 속인 텍스트/SVG/빈 파일은 매직바이트 검사(`detectImageFormat`)에서 `400 VALIDATION_ERROR`로 거부되어야 한다.
- 5MB 초과 파일은 `413 PAYLOAD_TOO_LARGE`로 거부되어야 한다.
- IP 레이트 리밋(분당 10회) 초과 시 `429 TOO_MANY_REQUESTS`로 차단되고 Supabase Storage `fetch`는 호출되지 않아야 한다.
- Supabase Storage 키 미설정 시 `503 STORAGE_NOT_CONFIGURED`, 업스트림 오류/타임아웃 시 `502 STORAGE_UPLOAD_FAILED`를 반환하고 내부 키는 노출되지 않아야 한다.
- 발급된 `photoUrl` 형식이 `POST /api/spaces` 및 `POST /api/spaces/:roomId/profiles`의 `photoUrlSchema`를 그대로 통과하고, Swagger `/api/docs-json`에 `multipart/form-data` `file` 바이너리 스키마가 노출되어야 한다.

---

### Task 1: 매직바이트 검증 · `SupabaseStorageService` · `UploadController` · `UploadModule` 구현

**Files:**
- Create: `src/modules/upload/image-magic-bytes.ts`
- Create: `src/modules/upload/dto/upload-profile-photo.response.dto.ts`
- Create: `src/modules/upload/supabase-storage.service.ts`
- Create: `src/modules/upload/upload.controller.ts`
- Create: `src/modules/upload/upload.module.ts`
- Modify: `src/app.module.ts`
- Modify: `.env.example`
- Test: `src/modules/upload/image-magic-bytes.spec.ts`
- Test: `src/modules/upload/supabase-storage.service.spec.ts`
- Test: `src/modules/upload/upload.controller.spec.ts`

**Interfaces:**
- Produces:
  - `MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024`, `DetectedImageFormat`, `detectImageFormat(buffer: Buffer): DetectedImageFormat | null`
  - `SupabaseStorageService.uploadProfilePhoto(buffer: Buffer, format: DetectedImageFormat, options?): Promise<string>`
  - `UploadProfilePhotoResponseDto` (`{ photoUrl: string }`)
  - `UploadController.uploadProfilePhoto(file?: UploadedPhotoFile): Promise<UploadProfilePhotoResponseDto>`

- [ ] **Step 1: Write failing unit tests in `image-magic-bytes.spec.ts`, `supabase-storage.service.spec.ts`, and `upload.controller.spec.ts`**
  - `image-magic-bytes.spec.ts`: recognizes JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`), WebP (`RIFF....WEBP`) and returns `null` for SVG, GIF, plain text, and truncated buffers.
  - `supabase-storage.service.spec.ts`: throws `503 STORAGE_NOT_CONFIGURED` when URL/key missing, calls `fetch` to `/storage/v1/object/<bucket>/profiles/<uuid>.<ext>` with `Authorization`/`apikey` headers and returns public URL on `200`, throws `502 STORAGE_UPLOAD_FAILED` on upstream `500` or rejected fetch without leaking key.
  - `upload.controller.spec.ts`: throws `400 VALIDATION_ERROR` when file missing/empty or magic-bytes unsupported, delegates valid image buffer to `SupabaseStorageService.uploadProfilePhoto` and returns explicit `{ photoUrl }` DTO.
- [ ] **Step 2: Run unit tests to verify Red**
  - Run: `pnpm test src/modules/upload/`
  - Expected: FAIL.
- [ ] **Step 3: Implement `image-magic-bytes.ts`, `dto/upload-profile-photo.response.dto.ts`, `supabase-storage.service.ts`, `upload.controller.ts`, `upload.module.ts`, update `app.module.ts` and `.env.example`**
  - Register `UploadModule` in `AppModule`, keep `RateLimitGuard` imported cleanly.
  - Ensure Swagger `@ApiConsumes('multipart/form-data')` and `@ApiBody` file schema are added on `UploadController.uploadProfilePhoto`.
- [ ] **Step 4: Run unit tests and static checks to verify Green**
  - Run: `pnpm test src/modules/upload/ && pnpm run lint && pnpm run typecheck`
  - Expected: PASS.

---

### Task 2: E2E 통합 테스트 (`test/upload.e2e-spec.ts`), 전체 검증, OpenQodex 리뷰 및 배포 설정

**Files:**
- Create: `test/upload.e2e-spec.ts`

- [ ] **Step 1: Add E2E suite in `test/upload.e2e-spec.ts`**
  - Tests via real Nest app + `supertest` `.attach('file', ...)`:
    - Missing file & disguised SVG/text with `Content-Type: image/png` -> `400 VALIDATION_ERROR`
    - File larger than `5 * 1024 * 1024` bytes -> `413 PAYLOAD_TOO_LARGE`
    - Missing `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` -> `503 STORAGE_NOT_CONFIGURED`
    - Upstream Supabase 500 -> `502 STORAGE_UPLOAD_FAILED`
    - Valid PNG/JPEG/WebP with stubbed `fetch` -> `201` `{ photoUrl }` (and verify `photoUrl` passes `POST /api/spaces` on local DB or `photoUrlSchema`)
    - Exceeding 10 uploads/min -> 11th request returns `429 TOO_MANY_REQUESTS` without invoking `fetch`
    - Swagger `/api/docs-json` exposes `POST /api/uploads/profile-photo` with `multipart/form-data`
- [ ] **Step 2: Run full verification suite**
  - Run: `pnpm run format && pnpm run lint && files=$(git ls-files src test | grep -vE '^src/generated/|^src/db/|^src/infra/db/|^test/|\.repository(\.spec)?\.ts$' || true) && { [ -z "$files" ] || ! printf '%s\n' "$files" | xargs grep -nE 'generated/prisma|@prisma/|prisma\.service'; } && pnpm run typecheck && pnpm run build && pnpm test && pnpm run test:e2e`
  - Expected: Exit code 0, all unit & E2E tests pass.
- [ ] **Step 3: Commit, run OpenQodex review, open PR, and update k3s secret + `infra` config**
  - Commit on `feature/SW2-131-profile-photo-upload`, run `npx -y openqodex@0.16.0 review`, resolve any findings, push and open PR to `main`.
  - After user merges / approves infra step, add `SUPABASE_SERVICE_ROLE_KEY` to k3s Secret via SSH and update `infra/apps/backend/deployment.yaml` via PR.
