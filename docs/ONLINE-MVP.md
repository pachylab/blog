# 온라인 미리보기와 CMS

- 공개 읽기 https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/
- 관리자 화면 https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin
- 비발행 편집기 체험 https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/admin-demo
- 개발 브랜치 `codex/mvp`. 운영 `v4`와 GitHub Pages는 기존 방식대로 유지한다.

미리보기는 별도 Vercel Hobby 프로젝트이고 검색엔진에는 `noindex`를 반환한다. Quartz는 미리보기 빌드에서만 별도 baseUrl을 사용한다. 서버 함수가 설치된 GitHub App으로 관리자 권한을 확인한다. 편집기는 기존 Markdown과 중첩 경로를 읽고, 발행 요청 때 본문과 참조된 첨부를 개발 브랜치의 한 커밋에 저장한다. 이 탭에 임시 저장한 글은 GitHub에 업로드하지 않는다. 사용 중인 공개 저장소에 비공개 초안을 올리지 않는다.

## 작성과 복구

- 대시보드에서 수정일순 목록을 열고 제목, 경로, 본문 또는 중첩 카테고리로 찾는다. 새 글에는 영문 URL 이름과 선택 사항인 하위 경로를 지정한다. 기존 글을 편집하면 해당 주소로 저장한다.
- 편집기에서 Markdown과 수식·Mermaid를 확인하고 파일 선택, 드롭 또는 붙여넣기로 이미지를 추가한다. 편집 내용과 추가한 이미지는 현재 브라우저 탭에 자동으로 임시 저장된다. 같은 탭에서 새로고침하면 복구되며, 필요하면 임시 글을 JSON으로 다운로드할 수 있다.
- 다른 수정과 충돌하면 최신 GitHub 본문을 별도로 열어 검토한다. 변경을 병합한 뒤 저장 기준을 최신 버전으로 바꾸고 다시 저장한다. 저장 실패 중에도 편집 중인 임시 글을 사용할 수 있다.
- GitHub 저장은 공개 커밋을 만든다. 발행 상태에서 해당 커밋의 Actions와 미리보기를 확인한다. 체험 화면에서는 예제와 별도의 탭 임시 저장 공간을 사용하며 GitHub 요청을 보내지 않는다.

## 관리자 활성화

1. [GitHub App 설정](https://github.com/settings/apps/new)에서 App을 만들고 callback을 `https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin`으로 지정한다. 만료되는 사용자 토큰을 사용한다. 권한은 Contents 읽기·쓰기, Actions 읽기, Commit statuses 읽기와 자동 부여되는 Metadata 읽기로 설정한다. 설치 시 **Only select repositories**에서 `pachylab/blog` 하나를 고른다.
2. [미리보기 프로젝트 환경 변수](https://vercel.com/pachylab/pachylab-blog-preview/settings/environment-variables)에 아래 값을 등록한다. Vercel **Preview**의 `codex/mvp`에만 적용한다. 운영 GitHub Pages 프로젝트에는 설정할 필요가 없다.
   - `PACHYLAB_GITHUB_APP_CLIENT_ID`에는 GitHub App의 Client ID를 저장한다.
   - `PACHYLAB_GITHUB_APP_CLIENT_SECRET`은 비밀 변수로 저장한다.
   - `PACHYLAB_CMS_SESSION_KEY`는 암호학적으로 무작위인 32바이트를 Base64URL로 인코딩한 43자 값을 비밀 변수로 저장한다.
   - 기본 허용 GitHub 사용자 ID는 `262262308`이다. 다른 관리자를 명시적으로 승인한 경우에만 `PACHYLAB_ADMIN_IDS`를 설정한다.
3. 환경 변수를 적용해 같은 미리보기 프로젝트를 재배포한다. 설정이 없는 기존 배포는 쓰기를 거절한다.

## 자동 미리보기 발행

`codex/mvp` push는 검사와 Quartz 빌드를 실행한다. Vercel에서 자동 발행을 활성화하려면 Vercel Git 연동이 `pachylab/blog`에 접근할 수 있어야 한다. 미리보기 프로젝트에서 대상이 `codex/mvp`인 Deploy Hook을 만들고 GitHub Actions 비밀 변수 `PACHYLAB_PREVIEW_DEPLOY_HOOK`으로 저장한다. workflow는 빌드 성공 후 그 격리 프로젝트의 hook만 호출한다. Vercel Git 자동 배포와 hook 중 한 가지 트리거만 사용한다. 이 프로젝트에서 hook 없이 수동 검증 배포를 만들 경우 반드시 동일한 개발 SHA를 선택한다.

CMS는 GitHub 커밋, Actions 실행, 미리보기 HTTPS에서 제공되는 동일 SHA와 글 HTML을 확인한 뒤에만 발행 완료로 표시한다. 오류가 나면 글과 이미지의 Git 이력을 유지하고, 동시 편집 충돌이면 최신 글을 다시 연다. 미리보기 복구에는 해당 개발 SHA를 격리 프로젝트에 다시 배포하거나, 승인된 수정 커밋을 올린다. 미리보기 배포에 실패하면 Actions에서 빌드와 배포 실패 원인을 확인한 뒤 같은 개발 SHA를 미리보기에 재배포한다. 콘텐츠 자체에 문제가 있으면 현재 개발 브랜치에서 해당 발행 커밋만 되돌리는 새 커밋을 검토하고 URL과 첨부를 다시 검사한다.

## 운영 출시와 롤백

1. 위 설정을 적용하고 미리보기에서 허용된 관리자의 로그인과 로그아웃, 새 글·이미지 저장, 기존 글 수정, Actions와 실제 URL까지 검증한다. 기존 URL과 콘텐츠 지문도 운영 기준과 비교한다.
2. 운영 승인 후 검토한 변경만 `v4`에 반영하고 Pages Actions 결과와 주요 URL을 확인한다. 출시 직전 `v4` SHA와 마지막 성공 Pages 실행을 기록한다.
3. 운영 문제가 생기면 출시 변경을 되돌리는 새 커밋으로 Pages를 다시 빌드한 뒤 기존 글·첨부·URL을 확인한다. 미리보기 장애 시 마지막 성공 SHA를 격리 프로젝트에 다시 배포한다.

## 검증 범위

GitHub Actions의 `remote-browser` 작업의 스크린샷과 `remote-browser.json`은 실제 HTTPS 주소를 대상으로 한다. 체험 화면의 수식, Mermaid, 첨부 방식 세 가지와 임시 글 복원도 이 작업에서 확인한다. `npm run web:build`, Playwright 설치 후 `node tools/web/verification/cms.mjs`로 격리 CMS 흐름을 재현할 수 있다. 서버 테스트는 설정 누락, 권한 거부, OAuth state·PKCE, 세션, 충돌, 한 커밋의 이미지·Markdown과 발행 확인 규칙을 모의 API로 점검한다. 실제 관리자 로그인과 CMS를 통한 GitHub 쓰기는 App 및 비밀 설정 후 검증한다.
