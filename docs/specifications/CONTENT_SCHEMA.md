# 콘텐츠 스키마

검증된 단일 저장소의 공통 필드는 [메타데이터 모듈](../../tools/content/metadata.mjs)에서 관리한다. 기존 문서에는 새 필드를 일괄 추가하지 않는다.

## 현재

공통 형식은 UTF-8 Markdown이다. 두 편집기는 제목 최대 160자, 태그 최대 20개와 태그별 48자, 본문 최대 250,000바이트를 검사한다. 지원 이미지는 PNG/JPEG/GIF/WebP이며 글과 같은 디렉터리의 `media/<slug>/<hash>.<ext>`에 저장한다. 수정 시 기존 메타데이터를 보존하며 `title`과 `tags`를 반영한다. `created`는 누락된 경우 채우고 `modified`는 저장일로 기록한다.

- [온라인 CMS](../../tools/web/content.mjs)는 신규 글을 선택한 활성 카테고리의 등록된 물리 경로에 저장한다. slug는 영문 소문자·숫자·하이픈으로 최대 80자이며 `index`는 예약한다. 하위 경로는 최대 5단계와 100자다. 기존 글에는 별도 경로 규칙을 적용한다. 요청당 이미지 최대 12개, 개별 2,000,000바이트와 합계 2,900,000바이트를 검사한다. [관리자 API](../../api/admin.js)의 JSON 한도는 4,200,000바이트다. 저장일은 Asia/Tokyo 날짜다.
- [로컬 편집기](../../tools/editor/server.mjs)는 작업 트리의 같은 레지스트리에서 경로를 확인하고 물리 위치와 공개 주소를 구분해 표시한다. 이미지 한도는 개당 5 MiB이며 저장일은 UTC 날짜다.

공개 빌드의 수집기는 초안과 해당 글의 관리되는 첨부를 제외한다. 브라우저 임시저장은 로컬에 보관한다. Git에 이미 들어간 글과 이미지는 공개 자료이며 사이트 표시 설정으로 Git 이력이 비공개가 되지 않는다.

## 스키마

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

이전 문서의 type 등 누락은 읽기 허용하고 인덱스와 일반 글을 구분한다. 스키마를 모르는 필드의 삭제·덮어쓰기를 금지한다. CMS 입력·저장·재열기·수정에서 필드 왕복을 검증하며 잘못된 날짜, 타입, 태그, 별칭 충돌을 거부한다. 발행 여부는 Actions와 실제 SHA/HTTP로 별도 확인한다. `contentId`는 문서 ID, `categoryId`는 논리적 소속이며 분류 이동 시 파일과 공개 URL을 유지한다. `series`, `seriesOrder`, `references`는 시리즈 정렬과 참고자료 표시에 사용한다. 즐겨 쓰는 문서 유형의 서식을 불러와 편집할 수 있다.

## 작성 원문 보존 및 검증

작성자가 제출한 Markdown 본문의 UTF-8 바이트를 그대로 저장한다. 줄바꿈, 들여쓰기, 표의 정렬, 코드·Mermaid·수식·Wiki 링크, 이미지 경로를 비롯한 서식은 작성자가 결정한다. 메타데이터 편집으로 지정한 frontmatter 필드 변경은 별도로 저장한다. 공개 렌더링에 필요한 경로 투영은 임시 빌드 입력에 적용한다.

`npm run check:format`은 개발 코드, 설정, 개발 문서에 Prettier를 적용해 검사한다. `npm run check:markdown`은 출판할 콘텐츠의 레지스트리와 경로, 메타데이터, URL 충돌을 임시 디렉터리에서 검증한다. 전체 `npm run check`는 두 검사와 타입 검사를 포함한다. [콘텐츠 검증기](../../tools/content/check.mjs)

저장 요청이 스키마, 경로, 권한 또는 이미지 검사를 통과하지 못하면 오류를 표시하고 편집 중인 글을 보존한다. 빌드 입력 검증이 실패하면 오류 위치를 확인한 뒤 원인을 직접 수정한다. 이미 Git에 저장된 원문은 이전 커밋에서 확인할 수 있다. [발행 절차](../operations/PUBLISHING.md)

본문에 HTML 예제를 적을 때는 인라인 코드나 코드 블록을 사용한다. 기존 정책에 따라 코드 밖의 raw HTML은 거부한다. 문서 링크에는 상대 경로, HTTP(S), 이메일 주소를 사용할 수 있다. 빌드 입력 단계에서 발행 대상 문서·앵커·이미지와 CMS 첨부의 형식·해시를 대조한다. 편집기 오류의 본문 행은 편집 영역의 첫 줄부터, CI 오류의 파일 행은 YAML을 포함한 원본 파일의 첫 줄부터 센다.
