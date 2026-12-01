# 작업 원장

상태 **RECONSTRUCTED**. 기록일 2026-12-01 JST.

| 작업 | 결과 | 증거 |
|---|---|---|
| ENV-02 | **NOT_VERIFIED**, 기술 재현 **PASS** | 동일 인스턴스 ID와 구성 버전. 빈 설치 경로와 독립 checkout에서 검증 |
| W00-REC | **RECONSTRUCTED** | 운영 기준과 로컬 전체 ref 이력에서 지정 문서 10개를 찾지 못했다. 이전 HEAD와 원격 브랜치는 확인되지 않았으며 첨부 원본과 패치도 없었다. |
| W00-D | 검증 실행 완료, 일부 **FAIL/BLOCKED/NOT_RUN** | [빌드·테스트·브라우저·성능](docs/baseline.md) |
| W00-E | 로컬 manifest와 복구 **PASS**, 목적지·운영 HTTP **BLOCKED** | [콘텐츠 이전과 복구](docs/baseline/security-migration.md) |
| G0 | **미충족** | 새 게시 환경 미검증, 기준 포맷 검사 실패, 외부 브라우저 자원 차단, 이전 목적지와 운영 URL 응답 미확인 |

운영의 원격 `v4`는 시작과 종료에 `bdf773754fddb49d50314f6646255fdc16b5899b`로 조회됐다. 작업은 별도 로컬 `codex/w00-foundation` checkout에만 기록했다. 다음 작업 ID는 **ENV-02 재검증**이다. 게시 환경에서 새 Cloud 인스턴스를 확인한 뒤 남은 G0 조건을 검토한다.
