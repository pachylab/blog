# 출시 및 실계정 검증 체크리스트

## G2 — 문서 기준

- W02 후보 검토 및 통합 SHA 확정.
- `npm ci`, `npm run check`, `npm test`, `npm run web:pages`, `npm run web:build` 성공.
- 현행 문서 링크, 이전 스냅샷, 기존 콘텐츠와 URL 보존 확인.
- 통합 SHA의 Actions 작업과 실제 Preview 배포 확인. 실행 결과는 [작업 원장](../../WORK_LEDGER.md)에 기록한다.

## W03 — Preview 실계정

- A. Preview 로그인은 사용자 확인으로 기록돼 있다. [작업 원장](../../WORK_LEDGER.md)
- B. 기존 관리자에서 **새 글**을 눌러 공개 가능한 실제 글을 작성한다. 제목·카테고리·고유 slug를 먼저 정하고 작은 JPG 또는 PNG 1개를 첨부한다. 필요한 Markdown 예시와 이미지가 **미리보기**에서 보이면 **GitHub 저장 및 발행 요청**을 누른다. [Preview 관리자](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin)
- C. **GitHub Actions** 링크를 열어 `verify`, `deploy-preview`, `remote-browser` 성공과 전체 커밋 SHA를 확인한다. GitHub 커밋에 글과 이미지가 함께 들어갔는지, **발행한 글 열기**에서 본문과 이미지가 보이는지 확인한다. 다음 저장 전에 이 SHA가 버전 표식과 일치하는지 기록한다. [Preview 버전 표식](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/build-version.json)
- D. 기존 글 `physical-ai/test`를 다시 열어 이미지가 편집기 미리보기에 보이는지 확인한다. 이미지 링크를 보존한 채 한국어 두 줄을 일반 엔터 한 번으로 나누어 입력한다. 다시 저장하고 두 번째 전체 SHA, Actions 실행 및 공개 본문의 변경을 C와 같이 확인한다. 동시 편집 충돌은 승인된 격리 자료로 검사한다.
- E. **로그아웃**한 뒤 로그인 화면으로 돌아오는지 확인한다. 같은 브라우저의 세션 응답에서 `authorized`가 `false`인지 확인한다. 비인증 쓰기 401 증거는 해당 SHA의 Actions 브라우저 검사에서 확인한다. [세션 상태](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin?action=session)

B의 작성·첨부·Git 저장과 D의 수정·재발행을 사용자가 확인했다. 두 번째 사용자 커밋은 `4c647a9b4c048c3ce6a15b8a98f6bc7524029a0d`다. 해당 Preview에서 공개 글과 JPG를 검증했다. 편집기 안의 이미지 육안 확인과 E의 실제 세션 로그아웃은 개별 증거를 기다린다. [작업 원장](../../WORK_LEDGER.md) · [재발행 실행](https://github.com/pachylab/blog/actions/runs/46750412875)

## W04~W07

- [x] 단일 저장소의 소스·분류·메타데이터 왕복, 기존 글·첨부·이전 URL 보존.
- [x] 격리 Chromium에서 공개 및 관리자 화면 너비 5종, 두 테마 및 키보드 흐름 확인.
- [x] 실제 콘텐츠·이미지 렌더링, 링크·검색·사이트맵·RSS, 로컬 성능 측정, 권한 검사 및 Git bundle에서 독립 복구.
- [x] 잔여 위험과 운영 선행 조건 기록. [보안 검토](../operations/SECURITY.md) · [검증 결과](../../WORK_LEDGER.md)

## W08 — 운영

- [ ] 소유자 승인, v4 보호/필수 검사/Pages 환경 확인.
- [ ] 정확한 후보 PR의 release-check 및 병합 SHA 확인.
- [ ] Pages 실제 공개와 별도 Production CMS 인증·실발행 검증.
- [ ] 롤백 기준과 결과 기록.

최종 판정은 [출시 기준](../planning/RELEASE_CRITERIA.md) 및 [원장](../../WORK_LEDGER.md)에 기록한다.
