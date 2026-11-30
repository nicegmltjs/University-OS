# 비공개 베타 검증 계획

현재 단계: 로컬 개발용 MVP. 결제·공개 배포는 비활성화 상태입니다. 아래 운영 검증을 통과하기 전에는 판매 가능한 서비스로 안내하지 않습니다.

## 로컬 재현

Node.js 22 이상에서 저장소 루트로 이동한 뒤 실행합니다.

```sh
npm ci
npx playwright install chromium webkit
npm test
npm run test:browser
npm run build
npm run dev
```

- `http://127.0.0.1:8765/demo.html`: 계정 없이 사용하는 로컬 데모.
- `http://127.0.0.1:8765/`: Supabase 연결 후 사용하는 계정 앱.
- 서버는 127.0.0.1에만 바인딩하며 `dist/`의 허용된 앱 파일만 제공합니다. Git 이력이나 서버 코드를 서빙하지 않습니다.
- 공개 설정은 `config.js`에 기본값으로 보관됩니다. 테스트 프로젝트 설정은 무시되는 `config.local.js`에 같은 `window.UNIVERSITY_OS_CONFIG` 형식으로 넣고 다시 빌드하세요. 공개 URL, publishable/anon key만 허용합니다. `paymentEnabled: false`를 유지합니다.
- 데모와 계정 앱의 저장소는 별개입니다. JSON 백업은 개인 학습 데이터를 포함하므로 직접 보관·삭제합니다.

## 테스트 범위

| 실행 | 검증하는 것 | 검증하지 않는 것 |
| --- | --- | --- |
| `npm test` | 데이터·UI 회귀, 삭제 요청 핸들러, 실제 PostgreSQL(PGlite)의 RLS/무료 한도/권한/삭제 FK | Supabase 호스팅 설정, Auth 서비스, 네트워크 |
| `npm run test:browser` | 실제 Chromium/WebKit 및 Supabase SDK로 로그인, 저장·재시도·오프라인·충돌, 계정 분리, 삭제 UI, 복구 이벤트, 손상 데이터 거부 | 실제 Auth/REST/Edge 서버는 HTTP 스텁; 실제 이메일·휴대폰 검증 아님 |
| GitHub Actions | 잠금 파일로 설치 후 같은 회귀·브라우저 테스트 | 현재 로컬 커밋은 푸시 전까지 원격 CI에 반영되지 않음 |

테스트는 실패 시 `test-results/`에 화면을 남깁니다. 자동 테스트는 가짜 계정과 가짜 학습 데이터만 사용합니다.

## 로컬 검증 결과 (2026-11-30)

- `npm test`: **90/90 통과**. 실제 PostgreSQL 엔진에서 RLS·TRUNCATE 거부·FREE 한도·유료 권한 보호·버전 충돌·삭제 cascade를 검증했습니다.
- `npm run test:browser`: **데모 Chromium + 계정 앱 Chromium/WebKit 통과**. 계정 앱은 320/390/768/1280px 전체 화면, 오프라인/실패 재시도, 저장 충돌 차단, 다른 탭의 로그인/로그아웃 반영, 계정 삭제 실패/성공, 비밀번호 복구 완료까지 검증했습니다.
- 실제 서비스 연결·휴대폰·공개 배포는 실행하지 않았습니다. 테스트용 Auth/REST/Edge 응답과 인증 스키마는 스텁입니다.
- 작업 시작 시 원격 `f7372a2`의 [quality checks](https://github.com/nicegmltjs/University-OS/actions/runs/46231636098) 및 [regression tests](https://github.com/nicegmltjs/University-OS/actions/runs/46231636066)가 성공 상태였습니다. 이번 변경은 로컬 커밋이며 원격 CI 결과와 구분해야 합니다.

## Supabase 테스트 프로젝트 연결 순서 — 아직 실행하지 않음

1. 운영 데이터가 없는 전용 프로젝트를 만들고 이메일 가입·확인을 설정합니다.
2. `supabase/schema.sql`을 검토 후 실행합니다. 기존 DB라면 백업과 권한 비교를 먼저 수행합니다. 새 베타 DB를 권장합니다.
3. Auth의 Site URL과 redirect allowlist에 정확한 로컬 앱 URL을 등록합니다. 복구 이메일은 `location.origin + location.pathname`으로 돌아옵니다.
4. 공개 URL/key를 `config.local.js`에 넣고 빌드합니다. 비밀키를 브라우저·Git에 넣지 않습니다.
5. 계정 삭제는 `supabase/functions/delete-account/` 서버 함수가 필요합니다. 함수 환경에 `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS`(쉼표로 구분한 정확한 origin)를 설정합니다. Supabase 기본 제공 환경변수 여부를 확인합니다. 함수 배포는 별도 운영 단계이며 이번 작업에서는 실행하지 않습니다.
6. 함수는 bearer를 `auth.getUser()`로 검증하고, 검증된 계정의 이메일과 제출 비밀번호로 재인증한 뒤 `auth.admin.deleteUser()`를 호출합니다. 요청의 사용자 ID나 이메일은 삭제 대상으로 사용하지 않습니다. 관리자 키는 서버에서만 사용합니다.
7. Auth rate limit 및 함수의 접근 제한을 설정하고 잘못된 비밀번호 반복 요청을 검사합니다. 현재 앱은 이메일/비밀번호 계정만 지원합니다. MFA·OAuth는 별도 설계와 검증이 필요합니다.

참고: [Supabase 계정 관리](https://supabase.com/docs/guides/auth/managing-user-data), [서버의 사용자 삭제 API](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser), [인증 이벤트](https://supabase.com/docs/reference/javascript/auth-onauthstatechange).

## 실제 2계정 승인 기준

각 항목에 날짜·브라우저·결과를 기록합니다. 아직 모두 미검증입니다.

- [ ] A/B 이메일 가입, 확인 메일, 로그인, 잘못된 비밀번호, 중복 가입, 로그아웃
- [ ] A의 모든 종류 데이터를 생성·수정·새로고침한 후 B에서는 보이지 않음
- [ ] B의 JWT로 A의 REST 조회·삽입·수정·삭제 요청이 거부됨
- [ ] FREE 강의 기록 21개/PRO 테마 변경 및 entitlements 직접 변경이 DB에서 거부됨
- [ ] 신뢰된 관리자만 PRO를 부여하고 만료 후 기존 기록은 편집/삭제되지만 추가 한도는 적용됨
- [ ] 두 탭/기기의 동시 편집 시 오래된 저장이 덮어쓰지 않음. 초안을 복사·백업한 뒤 최신 데이터 로드
- [ ] 저장 중 로그아웃/다른 계정 로그인, 토큰 만료/갱신, 느린 네트워크/오프라인 복구
- [ ] 복구 이메일을 같은/다른 탭에서 열어 새 비밀번호 입력·확인, 만료 링크 및 재사용 링크 거부
- [ ] 삭제 취소/틀린 비밀번호/함수 오류에는 계정과 데이터 유지
- [ ] 삭제 성공 시 auth.users, workspaces, entitlements 제거, A 로그인 불가, B 데이터 유지
- [ ] 삭제된 계정의 잔여 JWT로 데이터 재생성 불가. JWT 자체는 만료 전까지 존재할 수 있으므로 향후 새 테이블/Storage 정책에도 삭제 계정 검사를 적용
- [ ] iPhone Safari·Android Chrome에서 320/390px, 키보드, 가로 화면, 백업 다운로드/가져오기, 캘린더/시간표 내부 스크롤
- [ ] 키보드만으로 로그인·삭제 모달·취소 가능, 스크린리더 저장 상태/필드 라벨 확인

## 베타 운영 준비

- 소규모 초대 대상과 테스트 기간·문의 채널을 운영자가 확정합니다. 실제 학적·민감정보 대신 샘플 데이터로 시작합니다.
- 피드백에는 화면 이름, 재현 순서, 기대/실제 결과, 기기·브라우저, 발생 시간을 기록합니다. 비밀번호·토큰·전체 JSON 백업을 첨부하지 않습니다.
- 데이터 유실·다른 사용자 데이터 노출·삭제 오작동은 즉시 베타 중단 기준입니다. 원인 해결과 동일 시나리오 재검증 전에는 재개하지 않습니다.
- 운영자 연락처, 개인정보 처리방침, 보존/파기 기간, 백업 보존 정책, 이용약관을 확정하고 실제 동작과 대조합니다. 아직 완성된 법적 문서가 아닙니다.
- 이 저장소의 기존 `main`/Git 이력은 개인정보 검토 대상입니다. 이 작업은 이력 정리나 공개 배포를 하지 않습니다.
- 결제 검토는 별도 작업입니다. 구매 버튼은 비활성화 상태로 유지하며 실결제/정기결제/자동 갱신을 제공한다고 안내하지 않습니다.
