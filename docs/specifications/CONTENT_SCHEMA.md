# 콘텐츠 스키마

상태: 현재 구현과 W04 목표를 구분한다.

## 현재

공통 형식은 UTF-8 Markdown이다. 두 편집기는 제목 최대 160자, 태그 최대 20개와 태그별 48자, 본문 최대 250,000바이트를 검사한다. 지원 이미지는 PNG/JPEG/GIF/WebP이며 글과 같은 디렉터리의 `media/<slug>/<hash>.<ext>`에 저장한다. 수정 시 기존 메타데이터를 보존하며 `title`과 `tags`를 반영한다. `created`는 누락된 경우 채우고 `modified`는 저장일로 기록한다.

- [온라인 CMS](../../tools/web/content.mjs)는 신규 글을 `physical-ai`, `wiki`, `journal` 아래에 저장한다. slug는 영문 소문자·숫자·하이픈으로 최대 80자이며 `index`는 예약한다. 하위 경로는 최대 5단계와 100자다. 기존 글에는 별도 경로 규칙을 적용한다. 요청당 이미지 최대 12개, 개별 2,000,000바이트와 합계 2,900,000바이트를 검사한다. [관리자 API](../../api/admin.js)의 JSON 한도는 4,200,000바이트다. 저장일은 Asia/Tokyo 날짜다.
- [로컬 편집기](../../tools/editor/server.mjs)는 동일한 세 카테고리의 바로 아래 Markdown만 편집한다. 이미지 한도는 개당 5 MiB이며 저장일은 UTC 날짜다.

Quartz는 `draft: true`인 Markdown을 공개 출력에서 제외한다. 첨부는 별도로 처리하므로 제외 경로 밖의 이미지가 직접 제공될 수 있다. 공개 Git에 저장한 Markdown과 첨부는 공개 자료로 취급한다.

## W04 목표

| 필드                           | 규칙                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| title                          | 필수 문자열, 1~160자                                                                                              |
| description                    | 새 글 권장, 본문 요약 160자 이내                                                                                  |
| type                           | 새 글 필수: concept, technical-note, tutorial, experiment, paper-review, research-note, writeup, project, journal |
| status                         | 선택: working, reviewed, maintained. 문서 성숙도일 뿐 배포 상태 아님                                              |
| created / modified / published | ISO YYYY-MM-DD, 수정일은 생성일 이상; 발행일은 최초 실제 공개 기준으로 결정                                       |
| tags                           | 선택 문자열 목록, 기존 서버 한도 유지                                                                             |
| draft                          | Boolean. true는 공개 렌더 제외. 비공개 보장 아님                                                                  |
| listing                        | Boolean. 인덱스 페이지 true, 일반 글 false 또는 생략                                                              |
| aliases                        | 이전 경로의 호환용 slug; 예약·중복·순환 금지                                                                      |

```yaml
---
title: "드론 제어 시스템의 주기, 지연 및 지터"
description: "센서부터 모터 제어까지의 시간 특성 분석"
type: technical-note
status: working
created: 2026-12-01
modified: 2026-12-01
tags:
  - drones
  - real-time-systems
draft: false
---
```

이전 문서의 type 등 누락은 읽기 허용하고 인덱스와 일반 글을 구분한다. 스키마를 모르는 필드의 삭제·덮어쓰기를 금지한다. CMS 입력·저장·재열기·수정에서 필드 왕복을 검증하며 잘못된 날짜, 타입, 태그, 별칭 충돌을 거부한다. 발행 여부는 Actions와 실제 SHA/HTTP로 별도 확인한다.

## 작성 원문의 포맷 검사

두 편집기는 파일이나 Git blob을 쓰기 전에 프로젝트의 고정 Prettier 3.8.1로 완성된 Markdown을 정규화한다. 작성한 코드, Mermaid, 수식, Wiki 링크와 강제 줄바꿈이 있는 블록에서는 리터럴의 공백을 유지한다. 본문 구조나 frontmatter가 바뀌거나 두 번째 포맷 결과가 달라지면 저장을 중단하고 작성본을 보존한다. 개발 코드에는 기본 프로젝트 규칙을 적용한다. [공유 설정](../../prettier.config.mjs) · [저장 처리](../../tools/content-format.mjs)

`npm run check:markdown`은 같은 규칙을 콘텐츠에 적용하며 전체 공식 검사에도 포함된다. W00부터 동결한 홈 원문은 기존 예외를 유지한다. Vercel 함수는 프로덕션 의존성에서 Markdown 프린터를 정적으로 가져온다. 테스트는 서버가 만든 바이트를 격리한 프로젝트에서 검사하고 실제 Quartz HTML 및 첨부 내용을 대조한다.
