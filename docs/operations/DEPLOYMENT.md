# 배포 및 운영 출시 가이드

운영 자동 발행 후보는 [발행 절차](PUBLISHING.md#운영-자동-발행)를 따른다. 기존 보호 규칙과 배포 토큰을 유지하며, 저장소의 Allow auto-merge 활성화 및 실계정 검증은 별도 출시 게이트다.

## 관리자 도메인 통합

공식 관리자 주소는 `https://blog.pachylab.com/api/admin`이다. 운영 GitHub App의 기존 callback을 유지하고 위 주소를 추가한다. Vercel 기본 호스트는 전환 기간의 호환 관리자 주소이며, 두 호스트에서 별도의 Origin 바인딩과 host-only 세션을 사용한다. 운영 인증 설정의 다른 호스트와 임의의 Origin은 거부한다. Vercel 배포 승격 확인에는 기존 기본 호스트를 유지하고 공개 도메인의 인증 활성화와 정확한 OAuth callback 요청을 별도로 검사한다. 실제 사용자 OAuth 완료는 별도 검증 대상이다.

## U10 공식 주소 전환 후보

- 초기 U10에서는 공식 공개 주소를 `https://blog.pachylab.com/blog/`로 변경하고 기존 Vercel 관리자만 허용했다. 이후 관리자 도메인 통합에서는 위의 두 호스트 호환 정책을 적용한다.
- Vercel 및 Pages 빌드는 공식 공개 주소를 canonical·사이트맵·RSS에 사용한다. Vercel의 기본 호스트와 Preview에는 noindex를 유지한다. Pages의 기존 글 경로와 산출물은 백업으로 보존한다.
- 최초 전환 PR은 이전 운영 SHA의 세 HTTPS 주소를 검사한다. 승격 전후 기존 검증에 공식 공개 도메인 검사를 추가하며, 양쪽 배포 이후 별도 무인증 작업에서 세 주소의 SHA와 canonical을 확인한다. 실패 시 운영 원장에 기록한다.
- 실제 관리자 인증과 기존 주소 리다이렉트는 별도 검증 후 진행한다. DNS와 GitHub App의 OAuth callback은 이 후보에서 변경하지 않는다.

## U04~U05 운영 통합 후보 (미출시)

이 절이 아래의 기존 Pages 중심 운영 절차보다 우선하는 통합 후보 명세다. 운영 브랜치는 기존 `v4`를 유지하며, CMS는 보호된 `v4` 대상 PR을 생성한다. Vercel Production이 유일한 발행 성공 판정 대상이다. 현재 Vercel 기본 호스트를 유지하고 개인 도메인·OAuth·canonical URL·Pages 이전은 후속 U06~U09에서 처리한다.

- `release-check`는 비밀 없이 검사, 테스트, Vercel Production 모의 빌드와 Pages 빌드를 수행한다. 통합 브랜치 push와 v4 대상 PR은 검사만 실행한다.
- `deploy-production`은 보호된 v4의 현재 SHA에 한정한다. 소유자는 Actions 환경 `pachylab-production`을 생성하고 배포 브랜치를 v4로 제한하며, 가능한 경우 필수 검토자를 지정한다. 프로젝트 범위 `VERCEL_TOKEN`은 이 환경에 직접 등록한다. Preview 토큰을 자동 복사하거나 노출하지 않는다.
- Preview와 Production 모두 고정된 Vercel API 클라이언트로 정확한 Git archive를 업로드한다. 전체 Vercel CLI는 설치하지 않는다. Production 자동 도메인 할당을 끈 상태에서 후보를 생성하고 현재 alias 불변, provider metadata, SHA, 홈 및 CMS를 검사한 후 승격한다. 승격 뒤 실패 시 현재 alias가 해당 후보일 때만 직전 배포로 복구한다. 비동기 승격 상태가 불명확하면 관리자 확인이 필요하다.
- 운영 CMS의 Production 환경 변수와 GitHub App 설정이 필요하다. 고유 스테이징 주소에 보호가 걸려 있으면 무단 우회하지 않고 실패하도록 한다. API가 Git 메타데이터를 실제 빌드·함수에 전달하는지, staging 설정이 적용되는지는 실제 격리 검증 전까지 미확인이다.
- 기존 Pages를 삭제하지 않는다. 기존 사이트와 운영 도메인을 교체하는 병합·출시는 별도 G8/U11 승인 및 실제 검증 후 진행한다.
- U04~U05의 자동 검사는 통합 브랜치 Actions에서 실행한다. 운영 시크릿, 운영 배포, 브라우저 및 OAuth 실계정 테스트는 미실행이다.

- [Vercel 정식 블로그](https://pachylab-blog-preview.vercel.app/)는 루트에서 `/blog/`로 연결된다. 이 출시 브랜치의 커밋을 기존 프로젝트의 Production에 배포하고 `/blog/build-version.json`을 해당 커밋과 대조한다. 아래 GitHub Pages 및 `v4` 절차는 별도의 배포 경로다.
- [개발 미리보기](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/)와 [편집기 체험](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/admin-demo)은 계속 사용할 수 있다.
- [미리보기 관리자](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin)는 2026-12-01 사용자 정상 로그인 확인 상태다. 실제 관리자 글·이미지 저장과 자동 배포 복구를 확인했으며, 수정·재발행과 로그아웃을 실계정으로 확인할 차례다. [운영 관리자 예정 주소](https://pachylab-blog-preview.vercel.app/api/admin)는 승인 후 별도로 활성화한다.

## W01 기준 실행

기준 SHA `301446fcf941411212d9e0337a2659486e277938`의 [Actions 실행](https://github.com/pachylab/blog/actions/runs/46650850625)에서 96개 테스트와 verify/deploy-preview/remote-browser 작업 성공. CLI 계정 조회 404 후 Deployments API 대체 경로가 성공했고 최신 Preview가 READY였다. 이 상태는 운영 적용을 의미하지 않는다. 운영 `v4`는 기존 SHA를 유지했다.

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

## 운영 출시 전 사용자 설정

1. [GitHub App 등록](https://github.com/settings/apps/new)에서 운영 App을 만든다. 홈페이지는 `https://pachylab.github.io/blog/`, OAuth callback은 `https://pachylab-blog-preview.vercel.app/api/admin`을 사용한다. 만료되는 사용자 액세스 토큰을 사용하고, 사용하지 않는 웹훅은 비활성화한다. **Only select repositories**에서 `pachylab/blog` 한 곳에만 설치한다.
2. App 권한은 **Contents 읽기·쓰기**, **Actions 읽기**, **Pull requests 읽기·쓰기**, 자동 부여되는 **Metadata 읽기**다. 미리보기 권한과 비교하면 Pull requests 쓰기는 운영 검토 PR 생성에 필요하다. 미리보기의 자동 배포 상태는 Actions에서 확인하며, 해당 조회에는 Actions 읽기만 필요하다. Pages 배포 권한은 GitHub Actions의 Pages 배포 작업이 사용한다.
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

기본 관리자 GitHub 사용자 ID는 `262262308`다. 추가 관리자는 `PACHYLAB_ADMIN_IDS`로 설정한다.

## Preview 인증 구성 참고

기존 Preview App의 callback은 `https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin`이다. 해당 App의 자격 증명과 세션 키는 프로젝트의 **Preview 전체**에 설정돼 있다. 로그인 확인 상태와 남은 검증은 [작업 원장](../../WORK_LEDGER.md)에 기록한다.

## Vercel Preview 자동 배포

`pachylab/blog`의 `codex/mvp` push가 [워크플로](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml)를 시작한다. 검사·테스트·빌드를 통과한 SHA의 Git 아카이브를 기존에 검증한 Vercel Deployments API 경로로 프로젝트의 **Preview**에 올린다. `vercel.json`의 라우팅 규칙을 함께 전달한다. 통합 후보에서는 전체 Vercel CLI와 CLI 대체 경로를 제거했다. 배포가 준비되면 프로젝트, Preview 대상, SHA 표식, `noindex, nofollow` 헤더와 관리자 엔드포인트를 확인한 후 기존 주소에 할당한다. 주소에서 다시 검증하지 못하면 직전 배포로 복구하고 주소를 재확인한다. 재실행 중 더 새 커밋이 생기면 예전 커밋의 주소 할당을 중단한다.

자동 배포에는 GitHub Actions 환경 `pachylab-preview`의 `VERCEL_TOKEN` 비밀 한 개만 필요하다. 프로젝트·팀 ID는 배포 코드에 고정한다. 현재 Vercel에 연결된 GitHub 계정과 Deploy Hook은 이 과정에 관여하지 않는다. Vercel은 배포할 때 프로젝트의 전체 Preview 환경 변수를 적용한다.

1. 기존에 승인된 배포 토큰이 있으면 재사용한다. 새 토큰은 Vercel 계정의 토큰 설정에서 가능한 최소 권한으로 발급하고 [GitHub Environments](https://github.com/pachylab/blog/settings/environments)의 `pachylab-preview → Environment secrets → Add secret`에 직접 저장한다. 이 환경의 배포 브랜치를 `codex/mvp`로 제한한다. 토큰을 채팅, 저장소, 로그에 복사하지 않는다.
2. 최신 `codex/mvp` SHA의 [Actions 실행](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml)에서 **Re-run failed jobs**를 실행한다. `deploy-preview`와 `remote-browser` 성공 및 [공개 SHA](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/build-version.json)를 확인한다.
3. 토큰 설정 전에는 Actions에 토큰 누락이 표시된다. 같은 SHA의 수동 미리보기를 확인할 수 있으며, CMS는 이를 Actions 자동 배포와 구분한다. 실계정 글과 JPG의 Git 저장, 이후 수정 커밋의 자동 배포·응답 검증을 [작업 원장](../../WORK_LEDGER.md)에 구분해 기록한다.

## 실패와 롤백

- 빌드나 Pages 배포가 실패하면 연결된 Actions에서 원인을 확인한다. 일시 실패한 작업은 해당 SHA가 여전히 `v4`일 때 다시 실행한다. 아티팩트가 만료됐으면 같은 실행의 전체 작업을 다시 실행한다.
- 운영 콘텐츠 회귀 시 해당 변경을 되돌리는 새 PR을 열고 같은 보호·검사·배포 절차를 거친다. 초기 출시 변경을 되돌릴 때에도 `release-check`와 Pages 절차를 보존하면서 기존 콘텐츠·사이트 동작을 복원한다. 확인할 기준은 출시 직전 SHA와 주요 공개 주소다.
- 미리보기 자동 배포 실패는 [Actions](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml)의 해당 SHA에서 실패한 작업을 다시 실행한다. 운영 CMS만 문제가 있으면 마지막으로 검증한 Production CMS 배포를 복구한다.

## 검증 경계

W01에서 `gray-matter`의 중첩 `js-yaml` 의존성을 3.15.2로 갱신했다. 직접 의존성은 4.3.2다. 다른 의존성의 위험과 호출 경로는 감사 시점 증거와 최신 lockfile을 기준으로 검토한다. [감사 기록](../baseline/audit.md)

실제 미리보기의 브라우저 검사는 공개 경로, 탐색과 검색, PC·모바일, 편집기 체험, 미인증 쓰기 거부를 다룬다. 모의 GitHub 검사는 운영 앱 권한, 세션 분리, 브랜치 및 PR 검증, 중복 요청, 빌드·배포 실패와 병합 SHA 추적을 다룬다. Preview GitHub App 로그인은 사용자 확인 상태다. 개발 Preview의 실발행 증거와 실계정 재수정·로그아웃 상태는 원장을 따른다. 운영 적용에는 소유자 승인과 별도 실사용 검증이 필요하다. G0 판정은 기존 상태를 유지한다.
