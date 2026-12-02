# 발행 절차

## 공개 및 비공개 초안

공개 범위를 선택한다. 공개는 GitHub PR과 자동 발행을 사용한다. 운영 CMS의 비공개(미발행)는 같은 저장소의 `cms/private-notes` 브랜치 아래 `private-notes/<UUID>/`에 `note.md`, `meta.json` 및 `media/`를 분리해 저장한다. **저장소는 Public이므로 GitHub에서는 누구나 원문을 읽을 수 있다.** 다른 기기에서 운영 CMS로 로그인하면 저장한 초안을 불러올 수 있다. 미발행 브랜치 변경은 운영 및 Preview 배포를 실행하지 않는다. 비공개 원문 미리보기는 로컬 텍스트로 표시한다. 개발 환경의 비공개 저장은 브라우저 IndexedDB를 사용한다. 공개 전환은 기존 발행 절차로 진행하며 원본 미발행 글은 자동 삭제하지 않는다. 이미 공개된 글의 비공개 초안을 저장해도 공개본과 Git 이력은 삭제되지 않는다. 초안 삭제도 과거 Git 이력은 제거하지 않는다.

새 글은 기존 파일(초안 포함)과 공개 경로를 검사한다. 중복 시 사용 가능한 suffix를 제안한다. 추천 이름을 적용하면 현재 첨부 이미지 바이트를 유지하고 소유 이미지 상대 경로를 변경한다. 기존 글의 경로는 유지한다. 발행 시 서버가 다시 검증하며 동시 변경은 보호 규칙에 따라 중단한다.

## 운영 자동 발행

운영 CMS에서 공개 발행을 확인하면 검증된 Markdown 글과 새 첨부 이미지를 GitHub PR에 저장한다. 글 하나와 해당 글의 신규 이미지 외 변경, 삭제, 이동, 분류·템플릿 변경에는 기존 수동 검토를 유지한다.

저장소 Settings → General → Pull Requests의 Allow auto-merge를 한 번 활성화해야 한다. 기존 운영 GitHub App 사용자 인증을 사용하고 별도 장기 토큰이나 관리자 우회 권한은 추가하지 않는다. 필수 release-check와 최신 v4 조건을 유지한다.

자동 발행 PR은 `codex/publish/auto/<hash>`에 생성한다. 서버에서 변경 파일과 blob SHA를 대조하고, CI에서 기준 브랜치의 검증 코드로 단일 커밋·부모 SHA·해시 및 파일 경계를 검증한다. GitHub native auto-merge가 보호 규칙을 모두 통과한 경우에만 병합한다. 이미 검사에 통과한 경우에도 정확한 head SHA를 지정한 보호된 병합만 허용한다.

병합 전에는 발행 요청의 정확한 게시글 경로와 blob SHA를 브라우저의 복구용 편집본에 보관한다. 병합을 확인하면 같은 경로와 제출했던 SHA를 기준으로 수정 상태로 전환하며 이후 작성한 본문과 이미지를 보존한다. 이미 발행된 구형 편집본은 발행 상태의 기존 글 이어서 수정 버튼에서 최신 본문과 비교할 수 있다. 신규 글의 중복 검사와 기존 글의 버전 검사는 계속 분리한다.

검사 실패 또는 v4의 동시 변경이 있으면 기존 글과 PR을 보존하고 상태를 표시한다. 자동 병합 설정이 없거나 공급자 요청이 실패하면 검토 링크를 제공한다. 운영 배포 성공은 공식 도메인의 실제 SHA와 HTML을 확인하여 판정한다. 실계정 자동 발행은 별도 검증 대상이다.

Preview에서 글을 발행할 때는 W03의 작성, 미리보기, 저장·배포 확인 순서를 따른다. 검증 결과와 실행 링크는 [작업 원장](../../WORK_LEDGER.md)에 기록한다. [W03 절차](../verification/RELEASE_CHECKLIST.md#w03--preview-실계정)

미리보기에서 원문과 첨부를 확인한 뒤 저장한다. CMS는 작성자의 Markdown 본문을 그대로 보존한다. 검증 오류가 표시되면 편집 중인 글에서 문제가 된 필드나 첨부를 수정해 다시 저장한다. GitHub 저장 후 발행 상태에 전체 커밋 SHA가 표시된다. 이후 검사가 실패하면 **GitHub Actions**를 열어 같은 SHA의 실행과 실패 단계를 확인한다. [작성 원문 보존 및 검증](../specifications/CONTENT_SCHEMA.md#작성-원문-보존-및-검증)

- **Validate content registry and documents**는 `npm run check:markdown`으로 레지스트리, 문서 메타데이터, 공개 경로를 검증한다. **Check TypeScript**, **Check repository formatting**, **Run automated tests**는 각각 타입, 개발 파일의 형식, 자동 테스트를 검사한다. 과거 실행의 **Check content Markdown formatting**은 당시 게시글 형식 검사 단계였다.
- **Build Pages candidate**와 **Build Quartz preview**는 각각 Pages 후보와 미리보기 Quartz 빌드다. 의존성 설치, Vercel 배포, 배포 후 브라우저 검사는 별도 단계로 표시한다.
- 검사나 배포가 실패해도 저장된 커밋을 열어 내용을 확인할 수 있다. 원인을 수정해 저장하거나, 일시적 실패라면 해당 Actions 실행을 다시 시도하고 **상태 새로고침**을 누른다.

운영 통합 후보는 별도 승인 이후 Production CMS의 검토 PR → release-check → 소유자 검토·병합 → Vercel Production 스테이징·검증·승격 → 실제 URL 및 SHA 확인 순서다. Pages는 이전 주소 정리 전까지 별도로 같은 SHA를 배포하며 운영 발행 성공 판정에는 사용하지 않는다. 운영 보호 규칙 및 설정은 [배포 가이드](DEPLOYMENT.md)를 따른다.
