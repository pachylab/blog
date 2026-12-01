# 출시 및 실계정 검증 체크리스트

## G2 — 문서 기준

- [ ] W02 후보 검토 및 통합 SHA 확정.
- [ ] npm ci / check / test / web:pages / web:build 성공.
- [ ] 현행 문서 링크와 과거 스냅샷 보존 확인.

## W03 — Preview 실계정

- [x] A. 관리자 로그인 정상 — 사용자 확인, 2026-12-01. 독립 실세션 증거 아님.
- [ ] B. 공개 가능한 실제 글 1건을 작성한다. 실제 사용자 선택 제목/경로, Markdown 표·코드·수식·Mermaid, 비민감 이미지 1개, 미리보기 확인. 저장 후 반환 SHA와 GitHub 파일/첨부를 확인한다.
- [ ] C. 해당 커밋의 Actions verify/deploy-preview/remote-browser 성공을 확인한다. Preview build-version SHA 및 글 URL과 이미지 HTTP 응답을 대조한다. Preview noindex도 확인한다.
- [ ] D. 다시 열어 내용/이미지를 확인하고 본문 수정 및 두 번째 저장·배포를 확인한다. 충돌은 격리된 승인 fixture에서 확인하고 사용자 글을 덮어쓰지 않는다.
- [ ] E. 로그아웃 및 새 로그인, 비인증 쓰기 401 확인. 사용자 토큰·쿠키를 복사하지 않는다.

증거: 글 경로, 최초/수정 커밋 SHA, Actions 실행 링크, 실제 URL, 정상/실패 상태. 실제 CMS 세션을 사용할 수 없으면 BLOCKED로 기록하고 모의 검증으로 대체하지 않는다.

## W04~W07

- [ ] 레지스트리/스키마 왕복 및 기존 URL/첨부 회귀.
- [ ] 실제 UI PC/모바일/키보드/다크모드 검증.
- [ ] 실제 콘텐츠 렌더링 및 검색, 링크, SEO, 보안·성능, 백업/복구.
- [ ] 심각 결함 0 및 미해결 위험 명시.

## W08 — 운영

- [ ] 소유자 승인, v4 보호/필수 검사/Pages 환경 확인.
- [ ] 정확한 후보 PR의 release-check 및 병합 SHA 확인.
- [ ] Pages 실제 공개와 별도 Production CMS 인증·실발행 검증.
- [ ] 롤백 기준과 결과 기록.

최종 판정은 [출시 기준](../planning/RELEASE_CRITERIA.md) 및 [원장](../../WORK_LEDGER.md)에 기록한다.
