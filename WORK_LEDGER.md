# 작업 원장

기준: 2026-12-01 KST, 개발 기준 SHA `301446fcf941411212d9e0337a2659486e277938`, 운영 기준 SHA `bdf773754fddb49d50314f6646255fdc16b5899b`.

상태: PASS(명시된 증거 통과), USER_CONFIRMED(사용자 확인), PARTIAL(일부 확인), READY_FOR_REVIEW(검토 후보), BLOCKED(선행 조건 부족), NOT_RUN(미실행). 이전 원장과 G0 증거는 [보존 기록](docs/archive/phase-0/README.md)에 있다.

| ID | 상태 | 범위 및 증거 |
| --- | --- | --- |
| W00 / G0 | PARTIAL / 미충족 | 기존 판정 유지. 신규 Cloud 환경·원본 대조·이전 목적지 등 미확인 |
| W01 / MVP-WEB-01~05 | PASS (기준 SHA 범위) | [Actions 실행](https://github.com/pachylab/blog/actions/runs/46650850625): 96/96, Pages 및 Preview 빌드, 배포와 원격 Chromium 검사 |
| MVP-WEB-06 / W03-A | USER_CONFIRMED | 사용자가 Preview 관리자 로그인 정상 확인. 독립 실세션 재현 아님 |
| MVP-WEB-07 / W03-B~E | NOT_RUN | 실제 CMS 저장·이미지·수정·배포·재인증 검증 |
| MVP-WEB-08 / W08 | BLOCKED | 운영 승인 및 보호 규칙·Production CMS 설정 필요 |
| W02-A | PASS (정적 대조) | [기준 감사](docs/verification/W02-AUDIT.md) |
| W02-B | READY_FOR_REVIEW | 문서 책임 분리, 이전 원문 보존 및 호환 진입점 |
| W02-C | READY_FOR_REVIEW | [콘텐츠 분류](docs/specifications/CONTENT_TAXONOMY.md) |
| W02-D | READY_FOR_REVIEW | [스키마](docs/specifications/CONTENT_SCHEMA.md) |
| W02-E | READY_FOR_REVIEW | [URL 이전 계획](docs/specifications/CONTENT_MIGRATION.md) |
| W02-F | READY_FOR_REVIEW | [로드맵](docs/planning/ROADMAP.md), 출시 기준과 원장 통합 |
| G2 | PARTIAL | 문서 정적 검토 후보. 통합 SHA의 포맷 검사·테스트·빌드 및 승인 필요 |
| W04~W07 | NOT_RUN | 정보 구조 → 디자인 → 콘텐츠 기능 → 품질 감사 |

**다음 작업:** W02 후보 문서 검토 및 통합 검증(G2), 이어서 W03-B 실계정 발행 시나리오. W03-A는 반복 설정 없이 사용자 확인 상태로 유지한다. W03-B~E의 확인을 마치기 전에 W04 구현 또는 운영 전환을 완료 처리하지 않는다.

각 구현 완료 시 정확한 commit, 실행 URL 및 종료 결과를 이 원장에 추가한다. 이 문서에 증거 없는 자동 합격을 기록하지 않는다.
