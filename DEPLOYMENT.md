# 배포 기준

상태 **RECONSTRUCTED**.

현재 배포 구성은 기준 커밋의 `.github/workflows/deploy.yaml`을 참조한다. 검증은 고정 Node/npm, `npm ci`, Quartz 전체 빌드, 로컬 HTTP와 headless Chromium으로 진행한다. 현행 경로 보존을 기본 이전 안으로 삼고, 경로가 바뀔 때에는 승인된 고정 목적지와 별칭/리디렉션을 확인한다.

백업 복구 자료는 별도 비공개 경로에서 관리한다. 운영 배포와 DNS 변경은 Phase 0 범위 밖이다.
