# Pachylab Blog 운영 출시 가이드

- [현재 공개 블로그](https://pachylab.github.io/blog/)는 GitHub Pages의 `v4`를 제공한다.
- [개발 미리보기](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/)와 [편집기 체험](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/admin-demo)은 계속 사용할 수 있다.
- [미리보기 관리자](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin)는 인증 설정을 기다리고 있다. [운영 관리자 예정 주소](https://pachylab-blog-preview.vercel.app/api/admin)는 승인 후 별도로 활성화한다.

## 운영 발행 방식

| 구분     | 관리자 환경                                                  | GitHub 대상                                                                          | 공개 블로그       |
| -------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ----------------- |
| 미리보기 | Vercel Preview. 미리보기 브랜치 주소                         | `pachylab/blog`의 `codex/mvp`. 제목·본문과 첨부를 단일 커밋으로 저장                 | Vercel 미리보기   |
| 운영     | 기존 Vercel 프로젝트의 Production. 별도 관리자 호스트와 세션 | `pachylab/blog`의 `v4`를 읽고 서버가 만든 `codex/publish/<id>`에서 `v4` 대상 PR 생성 | 기존 GitHub Pages |

운영 CMS는 `v4` 보호가 확인되면 검토 요청을 받는다. 승인한 글과 첨부는 PR을 열 때 공개 GitHub에 기록되며, 초안은 작성 중인 브라우저 탭에만 저장된다. 같은 기준 커밋과 변경 내용의 요청을 다시 보내면 기존 Git 검토 브랜치와 PR을 재사용한다. 변경된 파일의 버전이 다르면 편집 내용을 보존하고 최신 파일과 비교한다.

`release-check`가 PR에서 타입, 포맷, 테스트, Pages용 Quartz 빌드를 검사한다. 저장소 권한을 가진 담당자가 검사와 변경 사항을 확인하고 병합한다. `v4`에 들어간 커밋의 검사가 성공하면 Pages가 같은 SHA의 아티팩트를 배포한다. 오래된 실행을 다시 실행해도 현재 `v4` SHA와 다르면 배포 단계에서 중단한다. CMS는 병합 SHA의 Actions 성공, [Pages 버전 표식](https://pachylab.github.io/blog/build-version.json), 게시글 HTML을 확인한다.

## 승인 전 출시 패키지

- 출시 대상은 이 문서와 웹 검증을 포함한 [codex/mvp의 검증 완료 커밋](https://github.com/pachylab/blog/commits/codex/mvp/)이다. 정확한 SHA와 Actions 실행 링크는 작업 완료 보고에 기록한다.
- [운영 대비 변경 사항](https://github.com/pachylab/blog/compare/v4...codex%2Fmvp)에서 Quartz 4.5.2와 운영 콘텐츠를 보존했는지 확인한다. 운영 기준에 있던 파일의 Git blob은 동일하고, 개발 브랜치에는 기존 Physical AI 카테고리 페이지가 추가돼 있다.
- 초기 롤백 기준은 `bdf773754fddb49d50314f6646255fdc16b5899b` 및 마지막 성공한 [기존 Pages 실행](https://github.com/pachylab/blog/actions/runs/27900053933)이다. 출시 직전에 현재 `v4`와 마지막 성공 실행을 다시 기록한다.
- 운영 승인을 받은 뒤 정확한 후보 SHA의 `codex/mvp → v4` PR을 열고 `release-check` 성공을 확인한다. GitHub가 새 검사 이름을 표시한 뒤 보호 규칙을 적용하고 병합한다. 운영 반영과 보호 규칙 적용에는 저장소 소유자 승인이 필요하다.

## 반드시 필요한 사용자 설정

1. [GitHub App 등록](https://github.com/settings/apps/new)에서 운영 App을 만든다. 홈페이지는 `https://pachylab.github.io/blog/`, OAuth callback은 `https://pachylab-blog-preview.vercel.app/api/admin`을 사용한다. 만료되는 사용자 액세스 토큰을 사용하고, 사용하지 않는 웹훅은 비활성화한다. **Only select repositories**에서 `pachylab/blog` 한 곳에만 설치한다.
2. App 권한은 **Contents 읽기·쓰기**, **Actions 읽기**, **Pull requests 읽기·쓰기**, 자동 부여되는 **Metadata 읽기**다. 미리보기 권한과 비교하면 Pull requests 쓰기는 운영 검토 PR 생성에 필요하다. Commit statuses 읽기는 Vercel 상태를 보는 미리보기 App에만 필요하다. Pages 배포 권한은 GitHub Actions의 Pages 배포 작업이 사용한다.
3. [Vercel 환경 변수](https://vercel.com/pachylab/pachylab-blog-preview/settings/environment-variables)에서 아래 값을 **Production**에만 등록한다. 기존 프로젝트와 확인된 기본 Vercel 도메인을 사용한다.

   | 변수                                | 값                                                                                |
   | ----------------------------------- | --------------------------------------------------------------------------------- |
   | `PACHYLAB_GITHUB_APP_CLIENT_ID`     | GitHub App의 General 설정에 표시되는 Client ID                                    |
   | `PACHYLAB_GITHUB_APP_CLIENT_SECRET` | 같은 화면에서 생성한 Client secret. Vercel의 비밀 변수로 등록                     |
   | `PACHYLAB_CMS_SESSION_KEY`          | 무작위 32바이트를 패딩 없이 Base64URL로 인코딩한 43자 값. 별도의 비밀 변수로 등록 |
   | `PACHYLAB_CMS_MODE`                 | `production`                                                                      |

   세션 키는 로컬에서 생성해 클립보드로 전달할 수 있다. macOS 예시는 `node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))' | pbcopy`다. GitHub App 비밀과 세션 키는 Vercel 입력란에만 저장한다.

4. [`v4` 보호 규칙](https://github.com/pachylab/blog/settings/rules)에서 PR을 필수화하고 `release-check`와 최신 대상 브랜치를 요구한다. 강제 push와 브랜치 삭제를 제한하고 CMS App을 우회 허용 목록에서 제외한다. 단독 관리자도 수동 검토와 병합을 할 수 있다. 별도 검토자 승인은 검토자가 있는 경우 추가할 수 있다. [Pages 설정](https://github.com/pachylab/blog/settings/pages)은 **GitHub Actions**를 유지하고, [`github-pages` 환경](https://github.com/pachylab/blog/settings/environments)의 배포 브랜치를 `v4`로 제한한다.

## 설정 후 진행

1. 작업자가 승인된 초기 PR의 변경과 검사를 확인하고 병합 후 Pages를 검증한다. [홈](https://pachylab.github.io/blog/), [Wiki](https://pachylab.github.io/blog/wiki/), [About](https://pachylab.github.io/blog/about), [Physical AI](https://pachylab.github.io/blog/physical-ai/), 사이트맵 및 버전 표식의 SHA를 확인한다.
2. 작업자가 기존 Vercel 프로젝트에서 **병합된 `v4` SHA**로 Production CMS를 별도 배포한다. Vercel [프로젝트 설정](https://vercel.com/pachylab/pachylab-blog-preview/settings)에서 기본 시스템 환경 변수가 노출되어야 한다. 앱은 `VERCEL_ENV=production`과 `VERCEL_GIT_COMMIT_REF=v4`를 확인한다. CMS 호스트는 운영 API와 편집 자원만 제공하고, 공개 블로그는 Pages 주소로 연결한다.
3. 실제 관리자로 로그인하고, 실제 콘텐츠 1건에 대해 작성·이미지 첨부·검토 요청을 확인한다. 그 PR의 검사 이후 병합을 승인하고 Pages에서 게시글·이미지·SHA를 확인한다. 같은 글을 수정해 이 흐름을 한 번 더 검증한다. 로그아웃 후 쓰기 요청이 거부되는지 확인한다.
4. 미리보기까지 자동 발행하려면 [Vercel Git 설정](https://vercel.com/pachylab/pachylab-blog-preview/settings/git)에서 `pachylab/blog` 연결을 승인한다. 저장소의 Vercel 설정은 Git 자동 배포를 `codex/mvp`에만 허용하고 Vercel 빌드 내부에서 타입·포맷 검사와 테스트를 실행한다. 빌드 중 Vercel이 변환하는 `vercel.json`의 저장소 원본 포맷은 GitHub Actions에서 검사한다. 기존 Deploy Hook 값이 있다면 해당 트리거는 정리한다. 저장소에 별도 Vercel 토큰이나 Hook 비밀은 필요하지 않다. 연결이 비어 있는 동안 수동 미리보기 배포와 CMS 자동 발행의 상태를 따로 판단한다.

기본 관리자 GitHub 사용자 ID는 `262262308`이며, 기본 주소와 브랜치에는 추가 변수가 필요 없다. 나중에 미리보기 관리자 쓰기가 필요하면 [미리보기 관리자 주소](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin)를 callback으로 사용하는 별도 App과 세션 키를 Vercel Preview에 등록한다. 추가 관리자가 필요한 경우에만 `PACHYLAB_ADMIN_IDS`를 설정한다.

## 실패와 롤백

- 빌드나 Pages 배포가 실패하면 연결된 Actions에서 원인을 확인한다. 일시 실패한 작업은 해당 SHA가 여전히 `v4`일 때 다시 실행한다. 아티팩트가 만료됐으면 같은 실행의 전체 작업을 다시 실행한다.
- 운영 콘텐츠 회귀 시 해당 변경을 되돌리는 새 PR을 열고 같은 보호·검사·배포 절차를 거친다. 초기 출시 변경을 되돌릴 때에도 `release-check`와 Pages 절차를 보존하면서 기존 콘텐츠·사이트 동작을 복원한다. 확인할 기준은 출시 직전 SHA와 주요 공개 주소다.
- Vercel 미리보기 재시도는 [Deployments](https://vercel.com/pachylab/pachylab-blog-preview/deployments)에서 해당 개발 SHA의 배포를 선택한다. 운영 CMS만 문제가 있으면 마지막으로 검증한 Production CMS 배포를 복구한다.

## 검증 경계

출시 경로에서 사용하는 구형 JS-YAML 의존성은 3.15.2로 갱신했다. 나머지 높은 등급 의존성은 현재 설정에서 관리자가 올리는 Markdown이나 이미지로 호출되는 경로가 확인되지 않았다. Favicon 변환은 저장소 아이콘만 읽고, TOML 전면 메타데이터와 그래프는 현재 레이아웃에서 사용하지 않는다.

실제 미리보기의 브라우저 검사는 공개 경로, 탐색과 검색, PC·모바일, 편집기 체험, 미인증 쓰기 거부를 다룬다. 모의 GitHub 검사는 운영 앱 권한, 세션 분리, 브랜치 및 PR 검증, 중복 요청, 빌드·배포 실패와 병합 SHA 추적을 다룬다. GitHub App 로그인, 실제 콘텐츠 요청과 자동 배포, 운영 환경 적용은 승인과 설정 이후 검증한다. G0 판정은 기존 상태를 유지한다.
