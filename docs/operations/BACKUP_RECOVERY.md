# 백업 및 복구

게시 전 기준 SHA와 콘텐츠·첨부 manifest, 현재 공개 URL, 마지막 성공 배포를 기록한다. Git bundle과 복구 테스트는 별도 비공개 경로에 보관하며 공개 저장소에 추가하지 않는다. 독립 checkout에서 파일 해시와 빌드 결과를 확인한다.

Preview는 실패한 배포를 기존 alias에서 되돌리는 경로를 확인하고 운영은 승인된 되돌림 PR 및 동일한 release-check/Pages 절차를 이용한다. CMS만 문제일 경우 별도 Production 배포 복구를 검토한다. 구체 명령·환경은 [배포 가이드](DEPLOYMENT.md), 초기 복구 증거는 [이전 보안/이전 감사](../baseline/security-migration.md)를 참조한다.

W07 후보에서 전체 이력을 포함하는 Git bundle을 비공개 경로에 생성했다. `git bundle verify` 후 빈 디렉터리로 복구하고 `git fsck --full`, 원본·복구본의 commit 및 tree 비교, 실제 Markdown·첨부 해시 검사, 의존성 설치 및 양쪽 빌드를 수행했다. 검증한 SHA와 결과는 [작업 원장](../../WORK_LEDGER.md)에 있다.

재실행할 때는 보존할 로컬 브랜치를 명시해 `git bundle create <비공개-경로> <브랜치>`를 실행한다. `git clone --branch <브랜치> <번들> <빈-디렉터리>`에서 복구한 후 `git rev-parse HEAD`와 `git rev-parse 'HEAD^{tree}'`를 원본과 대조한다. 승인한 변경을 되돌릴 때에는 새 커밋 또는 PR로 같은 검사를 거친다. 운영 적용 전까지 롤백 기준은 `bdf773754fddb49d50314f6646255fdc16b5899b`다.
