# W02-A 기준 감사

2026-12-01 KST. 코드 기준 [고정 SHA](https://github.com/pachylab/blog/tree/301446fcf941411212d9e0337a2659486e277938), [CI](https://github.com/pachylab/blog/actions/runs/46650850625). 운영 v4 `bdf773754fddb49d50314f6646255fdc16b5899b`. 기준 CI: 테스트 96/96, 세 작업 성공, 원격 브라우저 오류 0, Preview READY. CLI User not found 404 이후 Deployments API 대체 경로 성공.

| 불일치                                  | 고정 SHA 근거                                           | 정비                                   |
| --------------------------------------- | ------------------------------------------------------- | -------------------------------------- |
| 초기 아키텍처에 CMS 없음                | api/admin.js, tools/web/auth.mjs, content.mjs           | 현행/후보 아키텍처 분리                |
| CMS_SPEC 초기 단계 설명                 | admin-page.mjs, admin/editor.js, review.mjs             | 구현/목표 명세 분리                    |
| 작업 원장에 ENV-02가 다음 작업으로 중복 | WORK_LEDGER.md, docs/ROADMAP.md                         | G0 유지, W02~W08 순서 명시             |
| 로그인 및 배포 문서 낡음                | Actions 실행, 사용자 로그인 확인                        | USER_CONFIRMED와 실제 저장 미검증 구분 |
| 카테고리 중복 하드코딩                  | tools/web/content.mjs, admin-page.mjs, quartz.layout.ts | W04 공통 레지스트리                    |
| 홈 소개가 보안만 설명                   | content/index.md, physical-ai/index.md                  | W04/05 정보 구조 후보                  |
| 스키마와 문서 유형 부족                 | content.mjs, Quartz frontmatter                         | 목표 schema, 이전 호환                 |
| 운영 보호 미적용                        | v4 branch protected=false; dev deploy.yaml              | 운영은 승인 이후                       |

내용 파일은 18개이며 현재 경로·blob은 [manifest](w02-content-baseline.tsv)에 기록했다. 변경은 개발 Markdown 명세 및 증거 목록만 대상으로 한다. 원문 스냅샷은 동일 Git blob을 재사용한다.

초기 감사 세션에서는 GitHub Git 연결이 DNS 오류로 실패했다. 이 문서의 기준 실행은 W01 SHA에 해당한다. W02 후속 검사, 통합 SHA와 실계정 검증의 결과는 [작업 원장](../../WORK_LEDGER.md)에 기록한다.
