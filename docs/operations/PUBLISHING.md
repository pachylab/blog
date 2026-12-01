# 발행 절차

Preview에서 [관리자](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin)로 로그인하여 제목·분류·slug·태그·Markdown을 작성하고 이미지를 첨부한다. 공개 가능한 내용만 사용한다. 미리보기와 경로를 확인한 뒤 저장한다. GitHub 변경 SHA와 Actions verify/deploy-preview/remote-browser 성공, 실제 build-version 및 글/이미지 응답을 대조한다. 수정도 동일하게 확인한다.

실제 작성자가 W03을 수행하고 [체크리스트](../verification/RELEASE_CHECKLIST.md)에 커밋과 실행 링크를 기록한다. 인증 비밀이나 쿠키를 전달하지 않는다.

운영은 별도 승인 이후 Production CMS의 검토 PR → release-check → 소유자 검토·병합 → Pages 동일 SHA 배포 → 실제 URL 확인 순서다. 운영 보호 규칙 및 설정은 [배포 가이드](DEPLOYMENT.md)를 따른다.
