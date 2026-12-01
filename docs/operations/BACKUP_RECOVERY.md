# 백업 및 복구

게시 전 기준 SHA와 콘텐츠·첨부 manifest, 현재 공개 URL, 마지막 성공 배포를 기록한다. Git bundle과 복구 테스트는 별도 비공개 경로에 보관하며 공개 저장소에 추가하지 않는다. 독립 checkout에서 파일 해시와 빌드 결과를 확인한다.

Preview는 실패한 배포를 기존 alias에서 되돌리는 경로를 확인하고 운영은 승인된 되돌림 PR 및 동일한 release-check/Pages 절차를 이용한다. CMS만 문제일 경우 별도 Production 배포 복구를 검토한다. 구체 명령·환경은 [배포 가이드](DEPLOYMENT.md), 초기 복구 증거는 [이전 보안/이전 감사](../baseline/security-migration.md)를 참조한다.

W07에서 실제 후보의 복구 연습과 결과를 기록한다.
