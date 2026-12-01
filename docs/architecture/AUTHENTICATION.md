# 인증과 권한

현행 Preview는 GitHub App OAuth를 사용한다. `api/admin.js`와 `tools/web/auth.mjs`가 세션, OAuth callback, 허용 관리자, 저장소 권한 및 쓰기 요청을 확인한다. 잘못된 로그인, 취소, 설치 누락은 관리자 화면으로 돌아간다.

2026-12-01 사용자가 Preview 관리자 정상 로그인을 확인했다(USER_CONFIRMED). 기준 Actions 원격 검사에서는 활성화된 미인증 세션과 401 응답을 확인했으며 실제 사용자 쓰기는 검증하지 않았다.

운영은 별도 Production App/세션 키/호스트와 `v4` 조건을 적용한다. 권한은 Contents 읽기·쓰기, Actions 읽기, 운영에서 Pull requests 읽기·쓰기를 요구한다. App 설치는 blog 저장소로 제한한다. 토큰이나 세션 쿠키를 공유하거나 기록하지 않는다.

설정 및 장애 대응: [배포](../operations/DEPLOYMENT.md), [보안](../operations/SECURITY.md).
