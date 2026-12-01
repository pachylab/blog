# 작업 원장

기준은 2026-12-01 KST다. W01 개발 기준은 `301446fcf941411212d9e0337a2659486e277938`, W02 문서 브랜치의 원본은 `9988efdf1d148abdbd646fba61db5a6bd8d43685`, 운영 `v4` 기준은 `bdf773754fddb49d50314f6646255fdc16b5899b`다.

상태는 PASS(검사 통과), FAIL(실패), USER_CONFIRMED(사용자 확인), PARTIAL(일부 확인), READY_FOR_REVIEW(검토 후보), BLOCKED(선행 조건 부족), NOT_RUN(미실행)으로 기록한다. 이전 원장과 G0 증거는 [보존 기록](docs/archive/phase-0/README.md)에 있다.

| ID                  | 상태                 | 범위 및 증거                                                                                                                       |
| ------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| W00 / G0            | PARTIAL / 미충족     | 기존 판정 유지. 신규 Cloud 환경·원본 대조·이전 목적지 등 미확인                                                                    |
| W01 / MVP-WEB-01~05 | PASS (기준 SHA 범위) | [Actions 실행](https://github.com/pachylab/blog/actions/runs/46650850625): 96/96, Pages 및 Preview 빌드, 배포와 원격 Chromium 검사 |
| MVP-WEB-06 / W03-A  | USER_CONFIRMED       | 사용자가 Preview 관리자 로그인을 확인했다.                                                                                         |
| MVP-WEB-07 / W03-B  | BLOCKED / NOT_RUN    | 작업 환경에 실제 관리자 세션이 없어 글 작성·이미지 첨부·미리보기·GitHub 저장을 실행하지 않았다.                                    |
| W03-C               | BLOCKED / NOT_RUN    | 실계정 글의 첫 저장 SHA와 실제 자동 배포·본문·이미지 검증은 B 이후 실행한다.                                                       |
| W03-D               | BLOCKED / NOT_RUN    | 같은 글의 수정과 두 번째 SHA 배포는 C 이후 실행한다. 실계정 동시 편집 충돌은 승인된 격리 자료에서 검증한다.                        |
| W03-E               | BLOCKED / NOT_RUN    | 실제 세션의 로그아웃은 미실행이다. 비인증 쓰기 401은 별도의 자동 검사 대상이다.                                                    |
| MVP-WEB-08 / W08    | BLOCKED              | 운영 승인 및 보호 규칙·Production CMS 설정 필요                                                                                    |
| W02-A               | PASS (정적 대조)     | [기준 감사](docs/verification/W02-AUDIT.md)                                                                                        |
| W02-B               | READY_FOR_REVIEW     | 문서 책임 분리, 이전 원문 보존 및 호환 진입점                                                                                      |
| W02-C               | READY_FOR_REVIEW     | [콘텐츠 분류](docs/specifications/CONTENT_TAXONOMY.md)                                                                             |
| W02-D               | READY_FOR_REVIEW     | [스키마](docs/specifications/CONTENT_SCHEMA.md)                                                                                    |
| W02-E               | READY_FOR_REVIEW     | [URL 이전 계획](docs/specifications/CONTENT_MIGRATION.md)                                                                          |
| W02-F               | READY_FOR_REVIEW     | [로드맵](docs/planning/ROADMAP.md), 출시 기준과 원장 통합                                                                          |
| G2                  | PARTIAL              | W02 문서 보정 및 통합 커밋 검증 진행 중                                                                                            |
| W04                 | BLOCKED / NOT_RUN    | G2와 W03 통과 후 공통 분류 레지스트리와 스키마를 구현한다.                                                                         |
| W05~W07             | NOT_RUN              | W04 이후 디자인, 콘텐츠 기능, 품질 감사를 진행한다.                                                                                |

## G2 초기 검사

원본 W02 커밋을 Node.js 22.16.0 및 npm 10.9.2에서 확인했다. `npm ci`는 종료 코드 0이었다. 첫 `npm run check`는 타입 검사 후 현행 Markdown 8개의 Prettier 오류로 종료 코드 1이었다. 해당 파일에 고정 Prettier를 적용했으며 통합 후보의 전체 결과는 아래에 기록한다.

## 다음 검증

실제 관리자가 W03-B~E를 수행할 순서와 공유할 증거는 [W03 절차](docs/verification/RELEASE_CHECKLIST.md#w03--preview-실계정)에 있다. 협업 환경에서 확인한 Preview 세션 응답은 HTTP 200, `enabled: true`, `authorized: false`였다. 첫 글 발행과 같은 글 수정의 전체 SHA 두 개, Actions 실행 링크, 공개 글·이미지 주소, 로그아웃 결과를 수집한다.

각 구현 완료 시 정확한 commit, 실행 URL 및 종료 결과를 이 원장에 추가한다. 이 문서에 증거 없는 자동 합격을 기록하지 않는다.
