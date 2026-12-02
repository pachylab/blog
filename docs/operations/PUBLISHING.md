# 발행 절차

Preview에서 글을 발행할 때는 W03의 작성, 미리보기, 저장·배포 확인 순서를 따른다. 검증 결과와 실행 링크는 [작업 원장](../../WORK_LEDGER.md)에 기록한다. [W03 절차](../verification/RELEASE_CHECKLIST.md#w03--preview-실계정)

미리보기에서 원문과 첨부를 확인한 뒤 저장한다. CMS는 작성자의 Markdown 본문을 그대로 보존한다. 검증 오류가 표시되면 편집 중인 글에서 문제가 된 필드나 첨부를 수정해 다시 저장한다. GitHub 저장 후 발행 상태에 전체 커밋 SHA가 표시된다. 이후 검사가 실패하면 **GitHub Actions**를 열어 같은 SHA의 실행과 실패 단계를 확인한다. [작성 원문 보존 및 검증](../specifications/CONTENT_SCHEMA.md#작성-원문-보존-및-검증)

- **Validate content registry and documents**는 `npm run check:markdown`으로 레지스트리, 문서 메타데이터, 공개 경로를 검증한다. **Check TypeScript**, **Check repository formatting**, **Run automated tests**는 각각 타입, 개발 파일의 형식, 자동 테스트를 검사한다. 과거 실행의 **Check content Markdown formatting**은 당시 게시글 형식 검사 단계였다.
- **Build Pages candidate**와 **Build Quartz preview**는 각각 Pages 후보와 미리보기 Quartz 빌드다. 의존성 설치, Vercel 배포, 배포 후 브라우저 검사는 별도 단계로 표시한다.
- 검사나 배포가 실패해도 저장된 커밋을 열어 내용을 확인할 수 있다. 원인을 수정해 저장하거나, 일시적 실패라면 해당 Actions 실행을 다시 시도하고 **상태 새로고침**을 누른다.

운영 통합 후보는 별도 승인 이후 Production CMS의 검토 PR → release-check → 소유자 검토·병합 → Vercel Production 스테이징·검증·승격 → 실제 URL 및 SHA 확인 순서다. Pages는 이전 주소 정리 전까지 별도로 같은 SHA를 배포하며 운영 발행 성공 판정에는 사용하지 않는다. 운영 보호 규칙 및 설정은 [배포 가이드](DEPLOYMENT.md)를 따른다.
