# 작업 원장

## 기존 공개 글의 비공개 전환 후보

- PR #12의 163/163 검사와 운영 배포가 통과했고 PR #13의 기존 글 자동 수정·재발행도 운영 배포 실행 `46977012401`에서 성공했다. 미발행 브랜치의 실제 저장을 확인했다.
- 기존 비공개 저장은 공개본을 회수하지 않는 별도 복사였다. 기존 글의 연결 초안을 먼저 저장한 뒤 동일 경로의 공개 원본에 draft 표시를 적용하는 보호된 콘텐츠 PR을 요청하도록 보완한다. 새 초안의 저장 경로는 그대로 유지한다.
- 원본 소유 이미지와 Git 이력은 보존하며, 정확한 문서 버전과 동일 URL 재공개, 세 운영 주소의 404/410을 검증 대상으로 추가한다. 실제 비공개 전환 및 운영 반영은 아직 미검증이다.

## 공개 수정 이력 링크 및 기존 글 편집 상태 수정

- PR #9 통합 검사는 158/158 통과했고 운영 배포 실행 `46889812634`도 성공했다. 실계정 공개 글 PR #11은 자동 병합 후 운영 SHA `db7505c8c330d0651d537deca8d2d4cecdb3061f`의 [운영 배포](https://github.com/pachylab/blog/actions/runs/46898788983)가 통과했다.
- 공개 ResearchSources의 GitHub 수정 이력 링크를 제거하고 참고자료와 원본 Git 기록은 보존한다. 병합된 발행 요청의 경로 및 blob SHA를 편집 상태와 연결하여 같은 URL로 수정할 수 있도록 변경한다. 구형 발행 기록은 비교 후 명시적으로 기존 글에 연결한다.
- 발행 상태에 실제 병합 PR의 head SHA를 포함하고 제출 SHA가 다를 경우 편집 기준을 변경하지 않는다. 구형 편집본 복구와 서버의 기존 버전 충돌 검사를 유지한다.
- 이 후보의 CI와 실제 관리자 수정·재발행은 미검증이다.

## 관리자 도메인 운영 반영 및 CMS 통합 검증

- PR #10의 운영 SHA `c21e1405c4e489429a9916a9ba98dd150d7f1546`에서 [배포 및 세 주소 검증](https://github.com/pachylab/blog/actions/runs/46850085103)이 통과했다. 운영 GitHub App callback 추가는 사용자 확인이며 실제 OAuth 로그인 완료는 별도 검증 대상이다.
- 공식 관리자 주소와 Vercel 호환 주소의 호스트별 인증을 보존하면서 PR #9를 최신 v4와 통합한다. 직전 CI 형식 검사에서 실패한 네 파일에는 실제 Prettier 진단의 패치를 반영했다. 통합 후보의 전체 검사 및 실계정 발행은 아직 미완료다.

## CMS 미발행 브랜치 연동 후보

- 사용자 요청에 따라 공개 저장소 내 미발행 전용 브랜치 `cms/private-notes`와 `private-notes/`를 생성했다. 초기 SHA는 `37fc473f98be8cc7222b6e03c8ae6c73f76443be`다. GitHub 원문 열람 가능성을 수용한 블로그 미발행 보관이며 접근 제한 기능이 아니다.
- 운영 관리자 인증을 사용하는 초안 목록·조회·저장·삭제 API, UUID별 Markdown·메타데이터·첨부 저장, 버전 비교 및 비강제 ref 업데이트를 구현했다. 공개 전환 시 기존 초안은 유지한다. 개발 환경에서는 로컬 저장을 유지한다.
- CI 형식 검사 진단의 수정 내역을 반영했다. 추가 코드 및 실제 계정 검증은 미완료다. [발행 절차](docs/operations/PUBLISHING.md#공개-및-비공개-초안)

## CMS 공개 범위 및 Slug 개선 후보

- 기존 공개 저장소의 숨겨진 초안도 공개 Git 이력에 남으므로 브라우저에 별도로 저장하는 비공개 모드를 추가한다. 새 운영 글은 비공개로 시작하며 공개 발행은 명시적 선택 후 실행한다. 비공개는 로컬 브라우저에만 보관하고 서버 미리보기로 전송하지 않는다. 기존 공개 글의 비공개 전환 또는 기기 간 동기화는 제공하지 않는다.
- 신규 Slug 검증, 고유 이름 추천, 첨부 상대 경로 재설정 및 경쟁 충돌 차단을 추가한다. 자동 발행 PR #9에 통합하며 CI 및 실제 브라우저 검증은 아직 완료되지 않았다.

## U11 첫 실계정 발행 및 CMS 자동 발행 후보

- PR #8에서 실제 운영 관리자가 Markdown `content/physical-ai/test2.md`와 PNG를 생성했다. 보호된 v4에 `61ddd3ec9754dd04307a7421ebecb13cd04c92ad`로 병합했으며 [운영 배포](https://github.com/pachylab/blog/actions/runs/46827660521)가 성공했다.
- CMS 자동 발행 후보는 보호 규칙과 정확한 변경 범위를 확인한 글 PR만 GitHub native auto-merge에 등록한다. 저장소의 자동 병합 설정은 조회 시 비활성 상태였다. 수동 검토, 기존 주소, 인증과 롤백은 보존한다.
- 새 후보의 CI와 실제 관리자 자동 발행 및 수정·로그아웃은 아직 미검증이다. [발행 절차](docs/operations/PUBLISHING.md#운영-자동-발행)를 따른다.

## U09 운영 통합 성공 및 U10 대표 도메인 후보

- 운영 `v4`에 PR #5를 병합했고 최초 Vercel 검증 실패 후 이전 alias로 실제 복구했다. PR #6의 재시도 개선 후 [운영 실행](https://github.com/pachylab/blog/actions/runs/46815673764)이 성공했다. Pages와 Vercel은 `8eba004a18909c4ac9bb8be2a6ff24ad30734cc4`를 배포했다.
- U10: `blog.pachylab.com`의 Vercel 소유권 인증, Production alias 및 외부 DNS CNAME 일치를 확인했다. 공개 HTTPS 직접 검사는 작업 환경에서 불가했다.
- 이 후보는 공개 주소와 관리자 주소를 분리한다. PR에서 기존 배포의 세 주소를 HTTPS로 검증하고, 운영 배포 후 새 canonical, sitemap, RSS, SHA 및 관리자 호스트 경계를 검사한다. 기존 Pages와 Vercel 관리자 OAuth 주소는 보존한다.
- 후보 검사 및 운영 반영은 아직 미검증이다. 실제 로그인·글 발행·수정·로그아웃과 기존 Pages 리다이렉트는 후속 단계다.

## 블로그 통합 U04~U05

통합 브랜치 `codex/unify-blog-production`의 시작 SHA는 `763c638cb646ee04dbc48ff18f4eee275896ecd2`다. v4 기준 `bdf773754fddb49d50314f6646255fdc16b5899b`는 이 후보의 조상(45개 커밋 차이)이며 기존 콘텐츠 파일의 수정·삭제는 없다.

- U01~U03: PASS (Git 비교 및 통합 브랜치 생성).
- U04~U05: READY_FOR_REVIEW (코드 후보). CMS 발행 판정은 Vercel Production 작업과 실제 병합 SHA 및 글 URL을 요구한다. 검사 전용 브랜치 실행과 보호된 v4 전용 staging/promote/rollback 경로를 추가한다. Pages는 호환성 배포로 유지한다.
- 초기 [Actions 실행](https://github.com/pachylab/blog/actions/runs/46778007026)은 TypeScript와 콘텐츠 19개 검증을 통과했으나 형식 검사에서 실패했다. 형식 오류를 수정한 후보의 검증은 별도로 판정한다.
- U06~U11: NOT_RUN. 운영 환경의 토큰·보호 규칙, OAuth, 실제 Vercel provider metadata, staging 및 원격 브라우저 검증과 개인 도메인 전환은 후속 게이트다.
- 기존 운영 브랜치, 현재 Production 배포 및 DNS는 변경하지 않는다. [통합 운영 절차](docs/operations/DEPLOYMENT.md#u04u05-운영-통합-후보-미출시)를 따른다.

Vercel 정식 주소용 출시 후보는 검증된 미리보기 `a1847a276fdb698ffdf49428e7955de479b2ce49`를 기준으로 한다. 운영 산출물의 19개 경로와 대표 URL을 390px·1440px에서 확인했다. 테스트 글과 소유 JPG는 출시 브랜치에서 초안 처리했으며 미리보기 원본은 보존했다. 자동 테스트 136개가 통과했다. 교체 전 Vercel Production은 `dpl_9CaK3NUWseCWTBs7cyPzJte6JVpL`이다.

검증 기록은 2026-12-02 KST까지 반영한다. W01 개발 기준은 `301446fcf941411212d9e0337a2659486e277938`, W02 문서 브랜치의 원본은 `9988efdf1d148abdbd646fba61db5a6bd8d43685`, 운영 `v4` 기준은 `bdf773754fddb49d50314f6646255fdc16b5899b`다.

상태는 PASS(검사 통과), FAIL(실패), USER_CONFIRMED(사용자 확인), PARTIAL(일부 확인), READY_FOR_REVIEW(검토 후보), USER_ACTION_REQUIRED(실제 관리자 또는 소유자 조치 필요), BLOCKED(선행 조건 부족), NOT_RUN(미실행)으로 기록한다. 이전 원장과 G0 증거는 [보존 기록](docs/archive/phase-0/README.md)에 있다.

| ID                  | 상태                         | 범위 및 증거                                                                                                                                       |
| ------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| W00 / G0            | PARTIAL / 미충족             | 기존 판정 유지. 신규 Cloud 환경·원본 대조·이전 목적지 등 미확인                                                                                    |
| W01 / MVP-WEB-01~05 | PASS (기준 SHA 범위)         | [Actions 실행](https://github.com/pachylab/blog/actions/runs/46650850625): 96/96, Pages 및 Preview 빌드, 배포와 원격 Chromium 검사                 |
| MVP-WEB-06 / W03-A  | USER_CONFIRMED               | 사용자가 Preview 관리자 로그인을 확인했다.                                                                                                         |
| MVP-WEB-07 / W03-B  | USER_CONFIRMED / PASS (Git)  | 실제 관리자가 글 작성·JPG 첨부·GitHub 저장 성공을 확인했다. 단일 커밋에서 두 파일을 대조했다. 편집기 내 미리보기 육안 확인은 USER_ACTION_REQUIRED. |
| W03-C               | PASS (복구 커밋의 자동 배포) | 첫 실발행은 FAIL이었다. 아래에 원인, 복구 커밋 및 원격 증거를 기록했다.                                                                            |
| W03-D               | USER_CONFIRMED / PASS        | 실제 관리자가 기존 글을 수정·재발행했다. 사용자 커밋과 Preview SHA, 공개 글 및 JPG를 대조했다.                                                     |
| W03-E               | USER_ACTION_REQUIRED         | 실제 세션 로그아웃 및 세션 종료 확인. 비인증 요청은 별도 자동 검사.                                                                                |
| MVP-WEB-08 / W08    | READY_FOR_REVIEW (개발 후보) | G8 운영 전환은 USER_ACTION_REQUIRED. 실제 관리자 검증, 운영 승인 및 보호 규칙 적용이 필요하다.                                                     |
| W02-A               | PASS (정적 대조)             | [기준 감사](docs/verification/W02-AUDIT.md)                                                                                                        |
| W02-B               | PASS                         | 문서 책임과 호환 진입점을 정리했고 원문 스냅샷 12개를 대조했다.                                                                                    |
| W02-C               | PASS (명세)                  | 현행 분류와 W04 목표를 구분했다. [콘텐츠 분류](docs/specifications/CONTENT_TAXONOMY.md)                                                            |
| W02-D               | PASS (명세)                  | 두 편집기의 경로, 첨부, 메타데이터 규칙을 대조했다. [스키마](docs/specifications/CONTENT_SCHEMA.md)                                                |
| W02-E               | PASS (보존 및 명세)          | 기존 콘텐츠 18개와 두 빌드의 18개 URL을 확인했다. [URL 이전 계획](docs/specifications/CONTENT_MIGRATION.md)                                        |
| W02-F               | PASS                         | 단계별 게이트와 실계정 증거 기준을 정리했다. [로드맵](docs/planning/ROADMAP.md), [출시 기준](docs/planning/RELEASE_CRITERIA.md)                    |
| G2                  | PASS                         | 통합 커밋의 로컬 검사, 원격 3개 작업, 실제 Preview SHA 확인 완료                                                                                   |
| W04-A~E             | PASS (단일 저장소)           | 소스 어댑터·레지스트리, 메타데이터, 관리 및 공개 탐색, 기존 URL·본문·첨부 검증.                                                                    |
| W05 / W06           | PASS (개발 후보)             | 공개·관리 화면, 연구 문서 템플릿·시리즈·인용과 검색을 격리 Chromium에서 검증했다.                                                                  |
| W07                 | PASS (후보 검증)             | 독립 검토 후 재검증. 기존 About 링크 및 의존성 위험을 기록했다.                                                                                    |
| W09                 | NOT_RUN                      | 별도 승인 후 실제 저장소 분리·다중 저장소 운영 검증.                                                                                               |

## G2 초기 검사

원본 W02 커밋을 Node.js 22.16.0 및 npm 10.9.2에서 확인했다. `npm ci`는 종료 코드 0이었다. 첫 `npm run check`는 타입 검사 후 현행 Markdown 8개의 Prettier 오류로 종료 코드 1이었다. 현행 문서에 고정 Prettier를 적용했고 아카이브 원문을 보존했다.

## G2 통합 및 재검증

후속 보정 커밋 `19327f11517755519e3a024f976c84dca48eb8e1`에서 W02-A~F를 검증했고, 로컬 검사에 통과한 이 커밋을 `git merge --ff-only`로 `codex/mvp`에 통합했다.

| 검사                                                                             | 종료 코드 | 결과                                                                                                                |
| -------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                         | 0         | 고정 lockfile에서 537개 패키지 설치                                                                                 |
| `npm run check`                                                                  | 0         | 타입·포맷 통과                                                                                                      |
| `npm test`                                                                       | 0         | 96/96 통과                                                                                                          |
| `npm run web:pages`, `npm run web:build`                                         | 각 0      | 두 빌드의 사이트맵 URL과 대응 HTML 18개 및 버전 표식을 확인했다. 기존 운영 경로 17개와 Physical AI 경로를 포함한다. |
| `git ls-tree -r`, `git hash-object`, `sha256sum -c docs/baseline/content.sha256` | 각 0      | MVP 콘텐츠 18개와 v4 원본 콘텐츠 17개의 blob 일치. 동결 문서 12개, 기준 증거 8개 및 운영 파일 SHA-256 17개 일치     |
| 현행 Markdown 링크 검사, `git diff --check`                                      | 각 0      | Markdown 35개의 상대 링크와 앵커 109개 유효. About의 기존 `maps/*` 링크 6개는 W04에서 대상을 확인한다.              |

원격 `verify`, `deploy-preview`는 성공했다. Vercel CLI 계정 조회가 종료 코드 1로 끝났고 기존 Deployments API 대체 경로로 배포 `dpl_GZGd87qCy4SX9v1kcPiu6e4wRzX1`를 완료했다. 공개 버전 표식은 HTTP 200으로 위 통합 SHA를 제공했다. [Actions](https://github.com/pachylab/blog/actions/runs/46665244121) · [Preview 버전 표식](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/build-version.json)

첫 원격 브라우저 작업에서 `playwright install --with-deps chromium`의 Ubuntu 미러 글꼴 다운로드가 시간 초과됐다. APT 종료 코드는 100, Actions 단계 종료 코드는 1이었다. 해당 시도에서 브라우저 검사는 미실행이었다. [실패 작업](https://github.com/pachylab/blog/actions/runs/46665244121/job/142706814174)

실패한 작업을 같은 SHA에서 재실행했다. `verify`, `deploy-preview`, `remote-browser` 최종 결론은 성공이다. Chromium 145.0.7632.6에서 동일 SHA, 실제 Preview URL 18개, 모바일 화면 및 미인증 쓰기 HTTP 401을 확인했다. 요청 실패, 페이지 오류 및 콘솔 오류는 각 0건이었다. [성공한 브라우저 작업](https://github.com/pachylab/blog/actions/runs/46665244121/job/142710526620)

통합 전후 `git ls-remote origin`으로 `v4`와 W02 원본 브랜치의 기준 SHA를 대조했다. `git diff --exit-code`로 콘텐츠 외에 Quartz·관리자 API·테스트·lockfile·워크플로가 W01 기준과 같은지 확인했다.

## 다음 검증

실제 관리자가 W03-B~E를 수행할 순서와 공유할 증거는 [W03 절차](docs/verification/RELEASE_CHECKLIST.md#w03--preview-실계정)에 있다. 협업 환경에서 확인한 Preview 세션 응답은 HTTP 200, `enabled: true`, `authorized: false`였다. 첫 글 발행과 같은 글 수정의 전체 SHA 두 개, Actions 실행 링크, 공개 글·이미지 주소, 로그아웃 결과를 수집한다.

각 구현 완료 시 정확한 commit, 실행 URL 및 종료 결과를 이 원장에 추가한다. 이 문서에 증거 없는 자동 합격을 기록하지 않는다.

## W03 실제 첫 저장과 Preview 복구

사용자 커밋 `8d38093a4e0e94b9e2fbf47f71421dd399b25ef2`에 `content/physical-ai/test.md`와 76,685바이트 JPG가 함께 저장됐다. 원본 Markdown SHA-256은 `cc99a0c716b92ed78b7729484b362a77b4cbc8d8d8f015752dbe59e9803574f2`, JPG SHA-256은 `aa9fde302693b1252a23c76b52e6358b9d0b49b6a19b51a1314a90c020d3be7d`다. [사용자 커밋](https://github.com/pachylab/blog/commit/8d38093a4e0e94b9e2fbf47f71421dd399b25ef2)

Actions에서 `npm ci`는 성공했고 `npm run check`는 Prettier가 그 글의 공백을 지적해 종료 코드 1이었다. 이후 테스트, 두 빌드, 배포, 원격 브라우저 작업은 SKIPPED였다. 독립적으로 원본을 빌드하니 Quartz가 본문의 `./media/test/…jpg`를 잘못된 `../media/test/…jpg`로 렌더링했다. 원본 파일 경로, 이미지와 Git 이력을 보존하며 두 결함을 함께 복구한다. [실패 단계](https://github.com/pachylab/blog/actions/runs/46668865341/job/142718241420)

복구 후보의 로컬 검사에서 Node 22.16.0/npm 10.9.2로 `npm ci`, `npm run check`, `npm test`(97/97), `npm run web:pages`, `npm run web:build`가 모두 종료 코드 0이었다. CMS가 생성한 Git 트리 바이트를 격리된 Quartz에서 빌드했고, 로컬 편집기의 저장·재열기와 이미지 응답 경로를 확인했다. 실제 게시글 HTML의 이미지 주소는 `./media/test/aa9fde302693b1252a23c76b52e6358b.jpg`로 복구됐으며 산출물과 원본 JPG의 전체 SHA-256이 일치했다. 실제 계정으로 수정본을 저장하고 로그아웃하는 단계는 사용자 확인 대상이다.

### W03 첫 복구와 실계정 재발행 회귀

첫 복구 커밋 `cf96f35f69d330658b8f84b7fce076bd93751890`에서 Actions 세 작업이 성공했다. Vercel Preview `dpl_5reVEXkQ8P68HVmAFWwg31muuH1s`의 버전 표식이 같은 SHA였다. 원격 Chromium이 사용자 글과 이미지를 열었고 JPEG 전체 해시는 첫 저장과 같았다. 19개 사이트맵 경로 HTTP 200, 미인증 쓰기 401, 요청 실패·콘솔/페이지 오류 각 0건이었다. [복구 실행](https://github.com/pachylab/blog/actions/runs/46671921686) · [원격 브라우저](https://github.com/pachylab/blog/actions/runs/46671921686/job/142731040465)

**W03 재발행 FAIL / 사용자 확인.** 같은 Preview에서 실제 관리자가 재발행했을 때 “자동 서식이 본문 구조나 내용을 바꿉니다”라는 HTTP 422가 발생했다. 사용자의 미저장 본문은 수집하지 않았다. 고정 커밋에서 한 줄씩 쓴 두 한국어 문장과 영어 문장 두 줄로 같은 오류를 독립 재현했다. 저장 과정의 Prettier가 일반 줄바꿈을 공백으로 바꾸고 AST 비교가 저장을 거부했다.

후속 후보는 작성한 본문을 입력 그대로 저장한다. 서버가 YAML과 본문을 별도로 다루고, `npm run check:markdown`이 작성 콘텐츠의 구조·안전성·참조를 검증한다. 개발 코드·관리 문서의 Prettier와 타입 검사를 유지한다. 첫 커밋의 글 전체 바이트 및 JPG를 복원했다. 실제 관리자의 수정·재발행과 로그아웃은 USER_ACTION_REQUIRED이며 다른 단계는 독립 검증한다.

### W04–W08 출시 후보 이력

- `63dd457b9e0f94148da68189341ef3f76019f273`은 W04~W06 개발 체크포인트다. 단일 저장소의 소스·분류·상위 관계와 저장 위치를 레지스트리로 통합했다. 소스와 카테고리 추가, 이름·순서·상위 변경, 논리적 문서 이동은 확인과 리비전 검사를 거쳐 Git에 저장된다. W09의 실제 저장소 분리는 후속 단계다.
- W04-E는 W02의 기존 경로 18개와 원본 blob, 실제 W03 글·이미지, 옛 `wiki/security/` 주소를 기준으로 검사한다. Projects는 빈 분류 페이지를 제공한다. About의 기존 미해결 위키 참조 6개는 원문과 과거 증거를 보존한다.
- W05·W06은 격리 Chromium에서 360·390·768·1024·1440px, 밝은·어두운 테마, 키보드 탐색, 장문 표·코드 복사·수식·Mermaid, 상대 Wiki와 Backlinks, 시리즈 0→1, 자료 출처를 확인했다. 인증된 모의 GitHub에서 카테고리 편집·이동·오래된 탭 충돌·일괄 문서 이동을 검증했다.
- W07 독립 검토를 거쳐 참조 중인 첨부와 별칭 삭제 차단, 비공개 초안의 공개 Git 저장 차단, 허용 YAML 파서 고정, 중복 문서 ID 및 숨김 상위 분류 쓰기 차단, 상대 이미지·Wiki·쿼리·앵커 보존을 보강했다. G0의 종전 판정 및 운영 승인 절차는 별도로 관리한다.

### W03 재발행 정책과 후보의 독립 검증

검증 커밋 `45a7a3fab96eb383d7a5bb54b10a7a40154ea247`을 전체 이력 Git bundle에서 독립 복구했다. `git bundle verify`, `git fsck --full`, 양쪽 Git tree `ce9666297fd48556e3f2d7a58d7d649907f8649c` 비교가 통과했다. `git diff --exit-code 8d38093 HEAD -- content docs/archive/phase-0/snapshot` 결과는 비어 있었다. 번들은 비공개로 보관한다.

| 검증 대상    | 실제 결과                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 공식 명령    | Node 22.16.0과 npm 10.9.2에서 `npm ci`, `npm run check`, `npm test` 126/126, `npm run web:pages`, `npm run web:build` 모두 종료 0. 콘텐츠 입력 21개, Quartz Markdown 20개.                                                                                                                                                                                                                                                                                             |
| 작성자 입력  | 로컬 편집기의 실제 Git 커밋과 온라인 CMS가 생성한 blob을 사용했다. 온라인 쪽 격리 Git tree `edfe34cae59daa48453c33cbf6b219d1a26cc5c4`를 독립 체크아웃하여 공식 콘텐츠 검사와 Quartz 빌드를 실행했다. 한국어·영어, 빈 줄과 줄바꿈, 중첩 목록·인용, 강조, 코드, 수식, Mermaid, 표, Wiki 링크, 상대 이미지, 사용자 정의 YAML 필드를 확인했다.                                                                                                                             |
| 실패 처리    | 두 편집기에서 유효한 입력과 손상된 이미지를 구분했다. 격리 Chromium에서 본문 21행의 링크 오류 안내, 새로고침 후 원문과 첨부 복구, 충돌, 저장·배포 상태 분리를 확인했다.                                                                                                                                                                                                                                                                                                |
| W04-E        | 기존 19개 URL·수정일과 검색 문서, 앵커, JPG, About 본문, RSS 10개 항목, 동결 문서 12개 보존. 검색의 Wiki 표시 이름은 Knowledge Base로 바뀌었다. 20번째 URL은 빈 Projects 분류다. 기존 운영 manifest 17개 모두 일치.                                                                                                                                                                                                                                                    |
| W05~W07      | 격리 Chromium의 5개 너비와 밝은·어두운 테마, 카테고리·문서 이동과 충돌·오류 증거를 확인했다. 빈 브라우저 컨텍스트에서 로컬 페이지를 3회씩 읽었다. 390px 홈/기존 글 load 이벤트 중앙값은 136/157ms, 1440px은 159/166ms였다. 인터넷 성능은 별도 측정 범위다.                                                                                                                                                                                                             |
| 실제 Preview | [Actions 46676529278](https://github.com/pachylab/blog/actions/runs/46676529278)의 세 작업 성공. `dpl_Q8zLYkX5eJQT1tjS12FGSzUMrN7o` READY. 공개 SHA 일치, [원격 Chromium](https://github.com/pachylab/blog/actions/runs/46676529278/job/142747933327)에서 20개 경로 HTTP 200, 사용자 글 및 JPG HTTP 200·디코딩·원본 SHA-256 일치, 미인증 쓰기 401, 페이지·콘솔 오류와 요청 실패 각 0건. 공개 사이트맵 및 RSS를 같은 SHA의 Git 이력 없는 빌드와 바이트 단위로 대조했다. |

독립 검토에서 검색 카드가 색인 문자열을 HTML로 해석하는 경로와 `C++` 같은 기술 검색어 처리, 코드 예시에 등장한 Wiki 링크 때문에 관련 없는 문서 삭제까지 막히는 경우를 수정했다. 격리 Chromium에서 검색 기호와 예시 태그를 원문대로 표시하고 서식 있는 미리보기도 유지하는지 확인했다. 실제 참조 대상의 삭제 차단을 별도로 검증했다.

마지막 편집기 점검에서 HTML textarea가 CRLF 또는 혼합 줄바꿈 문서의 한 글자만 수정해도 다른 줄까지 LF로 바꾸는 것을 확인했다. 두 화면이 같은 입력 처리기를 사용해 변경 전후의 기존 줄 구분자와 마지막 줄바꿈 유무를 보존한다. 여러 줄의 일반 텍스트를 붙여넣을 때는 브라우저가 전달한 원문을 사용한다. 검색 회귀와 관리자 편집 화면의 격리 Chromium 검사도 Preview workflow에 연결했다.

W08의 후보 검토는 가능하다. G3의 기존 글 수정·실제 재발행·로그아웃과 G8의 운영 보호·승인·배포는 USER_ACTION_REQUIRED다. 원래 About 문서의 미해결 참조 6개와 [의존성 위험 검토](docs/operations/SECURITY.md)를 유지한다. 다음 작업은 W03-D/E 실계정 확인과 소유자 승인 후 W08 운영 전환이다. W09는 별도 확장 작업이다.

### W08 최종 기능 커밋 및 W03 재확인 범위

최종 기능 커밋은 `0bb77e2a593eacd26f5fba120c6d8e4316af6a99`다. 해당 SHA의 전체 이력 bundle을 빈 작업공간에 복구했다. Git tree `47b7f2e67f707456894285af47bc941e07997fd1`와 원본이 같았고 `git fsck --full`이 성공했다. `content/` 트리 `6da9b7d2d3a3724d1ca3a43df4cc1cdc8f8b6d53`는 사용자 첫 저장과 같다.

- **PASS** `npm ci`, `npm run check`, `npm test` 130/130, `npm run web:pages`, `npm run web:build`가 각각 종료 코드 0이었다. 두 빌드가 각각 20개 Markdown을 처리했다. 온라인 CMS의 실제 Git tree를 독립 체크아웃해 같은 콘텐츠 검사 및 Quartz 렌더러에 입력했다.
- **PASS** 격리 Chromium에서 두 편집기로 CRLF·LF 혼합 글의 한 글자를 수정하고 저장·재열기 후 나머지 바이트를 대조했다. 로컬의 일반 텍스트 붙여넣기와 온라인의 첨부 보존 및 충돌 처리를 확인했다. 새 검색 회귀 검사, 5종 화면 너비와 두 테마의 CMS 검증을 재실행했다.
- **PASS** 별도 검토자의 깨끗한 체크아웃에서 콘텐츠·레지스트리·관리 구조·줄바꿈 검사 31건과 여섯 가지 입력의 저장·재열기 바이트 대조를 수행했다. `git diff 8d38093 HEAD -- content`에 차이가 없었다.
- **PASS** [Actions 46678772977](https://github.com/pachylab/blog/actions/runs/46678772977)의 검사, 자동 배포, 격리·원격 Chromium 작업이 모두 성공했다. 기존 Preview alias가 Vercel `dpl_DiUeKyVnGU9RWGdrzmmLpumErTB3` READY와 같은 기능 SHA를 반환했다. 공개 20개 경로 HTTP 200, 기존 글의 JPG 전체 해시 일치, 미인증 쓰기 401, 콘솔·페이지 오류와 요청 실패 각 0건을 확인했다. [Chromium 작업](https://github.com/pachylab/blog/actions/runs/46678772977/job/142755414594) · [스크린샷과 원격 검증 결과](https://github.com/pachylab/blog/actions/runs/46678772977/artifacts/15505516838)
- **USER_ACTION_REQUIRED** 실제 관리자 세션에서 기존 테스트 글의 편집기 미리보기, 수정·재발행된 두 번째 사용자 SHA, 로그아웃을 확인한다. 개발자 복구 배포의 SHA는 실제 관리자 재발행의 증거와 구분한다. 운영 `v4` 조회값은 `bdf773754fddb49d50314f6646255fdc16b5899b`다.

이 원장 갱신 뒤 개발 브랜치의 최신 배포와 버전 표식은 [Preview workflow](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml?query=branch%3Acodex%2Fmvp)와 [공개 SHA](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/build-version.json)에서 확인할 수 있다.

### W03 실계정 재발행 및 W05 관리자 게시글 목록

실제 관리자가 기존 글을 수정하고 미리보기 발행 성공을 확인했다. 사용자 커밋 `4c647a9b4c048c3ce6a15b8a98f6bc7524029a0d`의 검사·배포·원격 Chromium 작업이 모두 성공했다. 해당 배포의 버전 표식, 수정 본문 및 JPG 전체 SHA-256을 대조했다. [사용자 커밋](https://github.com/pachylab/blog/commit/4c647a9b4c048c3ce6a15b8a98f6bc7524029a0d) · [Actions](https://github.com/pachylab/blog/actions/runs/46750412875)

같은 커밋의 실제 문서 19개로 격리 Chromium에서 관리자 목록을 비교했다. 1440×900에서 첫 제목의 위치는 1,199px에서 292px로, 390×844에서는 1,118px에서 326px로 올라왔다. 첫 화면에서 제목 전체가 보이는 글은 각각 0개에서 8개, 0개에서 7개가 됐다. 첫 수정의 스크린샷을 검토한 뒤 중복 분류명, 작은 선택 영역, 모바일에서 스크롤 중 목록으로 돌아가기 어려운 점을 다시 수정했다.

- 기존 글·첨부의 Git 트리는 사용자 커밋의 `9bce44042b4c5bdc0c28e0bbca5687d8049456d8`와 같다.
- **PASS** Node 22.16.0과 npm 10.9.2에서 `npm ci`, `npm run check`, `npm test`(130/130), `npm run web:pages`, `npm run web:build` 모두 종료 코드 0.
- **PASS** 격리 Chromium에서 `tools/web/verification/cms.mjs`와 체험 화면의 `verifyDemo`가 통과했다. 다섯 너비와 두 테마, 검색·필터·정렬, 키보드 글 열기, 모바일 화면 전환 중 미저장 본문과 검색어 보존을 확인했다. 배포한 커밋의 스크린샷은 해당 실행의 `pachylab-remote-browser` 아티팩트에 보관한다. [Preview 검증 실행](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml?query=branch%3Acodex%2Fmvp)

### W05 사용자 화면 재검토 — 홈 카드형 표현 제거

사용자가 Preview 홈의 큰 배경 박스, 둥근 모서리와 강조 상단선이 인위적으로 보인다고 확인했다. 디자인 커밋 `b02caf8d226f2cf1505be4af755021af808316c6`에서 소개 영역을 제목·설명·텍스트 링크·얇은 구분선만 남긴 문서형 구조로 바꿨다. 연구 분야도 배경 카드 대신 데스크톱 2열, 모바일 1열의 평면 목록으로 바꿨다. 콘텐츠, 관리자 게시 흐름과 운영 `v4`는 변경하지 않았다.

- **PASS** Node 22.16.0과 npm 10.9.2에서 `npm run check`, `npm test`(130/130), `npm run web:pages`, `npm run web:build`가 모두 종료 코드 0이었다.
- **PASS** 로컬 Chromium에서 1440×960과 390×844 홈을 렌더링했다. 소개와 분야 링크의 계산된 배경은 투명, 모서리 반경과 상단 테두리는 0이었다. 데스크톱 2열·모바일 1열 및 가로 넘침 없음도 확인했다.
- **READY_FOR_REMOTE** 원격 검증은 배포 SHA의 같은 계산 스타일을 검사하고 스크린샷을 남기도록 보강했다. `codex/mvp` 원격 반영과 Vercel Preview alias 갱신은 소유자 승인 후 수행한다.

### W05 넓은 화면에서 글 작성

기준 Preview 커밋은 `2fa6dc315f0f85834129ea5b67a935d38eae5c6f`다. 이 버전은 96rem 최대 너비, 글 목록, 기본 나란히 보기 때문에 2048px와 2560px 창에서 Markdown 입력란이 513px에 머물렀다. PC에서 글을 열거나 새 글을 누르면 기본 편집 화면에 작성 공간을 할당하고, 글 목록은 편집기 제목 옆에서 다시 열 수 있게 했다. 같은 글에서 목록을 여닫아도 선택한 편집 모드를 유지한다.

수정 전후 같은 글을 격리 Chromium에서 열어 측정했다. 2048px 창에서 글을 열었을 때 입력란은 513→1934px, 나란히 보기의 두 영역은 각각 513→961px였다. 1440px에서는 기본 입력란이 469→1326px로 넓어졌고, 390px 모바일 입력란은 338px였다. 키보드 선택, 저장 전 전환 취소, 글 읽기 실패, 검색·본문·첨부 유지, 임시 글 복구를 브라우저에서 확인했다. 배포 SHA와 화면 캡처는 해당 Preview 검증 실행의 버전 표식과 `pachylab-remote-browser` 아티팩트에서 대조할 수 있다. [Preview Actions](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml?query=branch%3Acodex%2Fmvp)

**PASS** Node 22.16.0과 npm 10.9.2에서 `npm ci`, `npm run check`, `npm test`(130/130), `npm run web:pages`, `npm run web:build` 모두 종료 코드 0. 격리 관리자와 빌드한 체험 화면의 Chromium 검사도 종료 코드 0이었다. 콘텐츠 트리는 `9bce44042b4c5bdc0c28e0bbca5687d8049456d8`로 기준 커밋과 일치한다.

### W05 공개 블로그 전체 검수와 미리보기

기준 Preview `baecf0129129266076e14dd5f6bd5abfcd97e2dc`에서 홈의 소개 박스 제거와 넓은 관리자 편집기가 함께 배포됐다. [배포 실행](https://github.com/pachylab/blog/actions/runs/46756281423)

수정 커밋 `39cbb22ad9ed8f76e8adf6b2ec87ecde0d0a9f80`에서 공개 블로그를 외부 미리보기 프레임에 표시할 수 있게 하고 관리자 경로의 프레임 제한은 유지했다. 본문 바로가기, 검색 결과와 문서 탐색기의 키보드 이동, 대표 주소와 공유 메타데이터, 잘못된 주소에서 홈으로 돌아가는 404 화면을 수정했다.

로컬 Chromium으로 사이트맵 20개 경로를 360·390·768·1024·1440px에서 렌더링했다. 100회 모두 가로 넘침과 브라우저 오류가 없었다. 내부 링크의 서로 다른 대상 21개, 대표 주소, 이미지, 404 응답을 확인했다. Node 22.16.0에서 정적 검사, 테스트 131개, 두 빌드와 격리 관리자·검색 브라우저 검사가 통과했다. 배포 검사는 실제 별칭의 버전을 대조하고 공개 페이지의 외부 프레임 표시와 데스크톱·모바일 전체 경로를 검증한다. [브랜치별 실행 결과](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml?query=branch%3Acodex%2Fmvp)

### W06 관리자 공용 글 템플릿 편집

개발 기준 `baecf0129129266076e14dd5f6bd5abfcd97e2dc`에서 기존 9개 문서 유형의 기본 제목과 Markdown 본문을 편집기에 연결했다. Preview는 인증된 관리자의 변경을 고정 파일 `content-templates.json`에 한 커밋으로 저장한다. 초기 설정은 빈 객체이며 기존 기본값을 사용한다. [관리 방법](docs/specifications/CMS_SPEC.md#공용-글-템플릿)

- **PASS** Node 22.16.0과 npm 10.9.2에서 `npm ci`, `npm run check`, `npm test`(135/135), `npm run web:pages`, `npm run web:build` 모두 종료 코드 0. 원래 글과 첨부의 Git 트리는 기준 커밋과 같다.
- **PASS** 격리 관리자 API와 Chromium에서 저장, 새로고침, 새 글에 삽입 및 저장, 두 번째 탭의 충돌과 편집본 보존을 검증했다. 로컬 편집기는 체크아웃에 새 설정이 반영되면 같은 템플릿을 읽었다. 닫힌 운영 PR의 중복 요청을 재현해 오류 처리와 회귀 검사를 추가했다.
- **NOT_RUN** 실제 관리자 계정으로 공용 템플릿을 바꾸는 시험과 운영 발행. 배포된 체험 화면의 PC·모바일 검증과 화면 캡처는 해당 커밋의 실행에서 확인할 수 있다. [Preview Actions](https://github.com/pachylab/blog/actions/workflows/mvp-verify.yml?query=branch%3Acodex%2Fmvp)
