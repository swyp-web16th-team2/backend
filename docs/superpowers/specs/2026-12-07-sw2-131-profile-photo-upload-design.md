# SW2-131 프로필 사진 업로드 API (`POST /api/uploads/profile-photo`) 설계

## 1. 목적 (Intent & Why)
- `SW2-131` (`FEAT-013`, [Input.porifleImgBox.tsx](file:///Users/purplemac5/PJ/swyp/frontend/src/features/Input/Input.porifleImgBox.tsx))에서 모임 공간 생성/초대 입장 시 사용자가 선택한 프로필 이미지 파일을 Supabase Storage에 저장하고, `POST /api/spaces` 및 `POST /api/spaces/:roomId/profiles`의 `photoUrl`에 바로 전달할 수 있는 공개 URL을 발급한다.

## 2. 범위 (Goals / Non-Goals / Anti-Goals)
- **목표 (Goals):**
  - `POST /api/uploads/profile-photo`로 `multipart/form-data` (`file` 필드) 단일 이미지를 받아 검증(최대 5MB, JPEG/PNG/WebP 매직바이트) 후 Supabase Storage 버킷(`profile-photos`)에 업로드하고 `{ photoUrl }`(`201 Created`)을 반환한다.
  - 비로그인 상태에서도 공간 생성·참가 전 호출이 가능하되, IP 레이트 리밋(`RateLimitGuard`, 분당 10회)으로 남용을 제한한다.
  - 환경 변수(`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)가 없어도 앱 부팅·`/health`는 유지하고 업로드 호출 시에만 `503 STORAGE_NOT_CONFIGURED`로 fail-closed 처리한다.
- **비목표 (Non-Goals):**
  - 기존 파일 삭제/고아 객체 GC 배치, 이미지 리사이징/재인코딩, `PATCH /api/me/profile`(`FEAT-023` 범위 제외), DB 마이그레이션.
- **피할 것 (Anti-Goals):**
  - 클라이언트의 `Content-Type`/파일명 확장자를 신뢰하거나 원본 파일명을 Storage 경로에 쓰지 않는다(`profiles/<uuid>.<ext>` 고정).
  - SVG 업로드 허용(XSS 위험), 새 npm 런타임 의존성 추가(`@nestjs/platform-express` 내장 `multer` 및 Node 내장 `fetch` 사용).

## 3. 검토한 방식과 선택 (Approaches)
- **방식 1 (선택): 서버 경유 업로드 (`POST /api/uploads/profile-photo`)**
  - 파일 크기·매직바이트·레이트 리밋을 백엔드가 직접 검증하고 1회 요청으로 `photoUrl`을 반환하므로 비인증 남용 방어와 프론트 연동이 가장 단순하다.
- **방식 2 (미선택): Signed Upload URL 발급**
  - 백엔드 부하는 적지만 비인증 상태에서 실제 파일 내용 검증과 Supabase Storage CORS 관리 부담이 크다.

## 4. 결정 사항 및 API 계약

### 엔드포인트: `POST /api/uploads/profile-photo`
- **인증·가드:** 비로그인 허용, `@UseGuards(RateLimitGuard)` (IP당 분당 10회, Guard가 Interceptor보다 먼저 실행되어 초과 시 파일 버퍼링 전 `429` 차단)
- **요청:** `multipart/form-data`, 필드명 `file`, 최대 크기 `5 * 1024 * 1024` bytes (`5MB`)
  - 파일 누락 → `400 VALIDATION_ERROR`
  - 5MB 초과 → `413 PAYLOAD_TOO_LARGE` (Multer `LIMIT_FILE_SIZE` + `HttpExceptionFilter`)
  - 매직바이트 불일치 (`JPEG` `FF D8 FF`, `PNG` `89 50 4E 47 0D 0A 1A 0A`, `WebP` `RIFF....WEBP` 외 모든 형식) → `400 VALIDATION_ERROR`
- **저장소 연동:**
  - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`(기본 `profile-photos`) 환경 변수 사용
  - `POST ${supabaseUrl}/storage/v1/object/${bucket}/profiles/${uuid}.${ext}` (`Authorization`/`apikey` 헤더, `AbortSignal.timeout(10_000)`)
  - 업스트림 오류/타임아웃 → `502 BAD_GATEWAY` (`STORAGE_UPLOAD_FAILED`)
- **응답 (`201 Created`):** `{ photoUrl: "${supabaseUrl}/storage/v1/object/public/${bucket}/profiles/${uuid}.${ext}" }`

## 5. 인프라·Supabase 설정
- Supabase 프로젝트(`yiuhwvartiqlgtsuidag`) Storage에 Public 읽기 허용 버킷 `profile-photos` 생성
- 홈서버 k3s Secret에 `SUPABASE_SERVICE_ROLE_KEY` 추가 및 `infra/apps/backend/deployment.yaml`에 `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, 시크릿 참조 반영(SSH 작업은 사용자 승인 후 진행)
