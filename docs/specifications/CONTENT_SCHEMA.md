# 콘텐츠 스키마

상태: 현재 구현과 W04 목표를 구분한다.

## 현재

UTF-8 Markdown. 신규 CMS 글은 영문 소문자·숫자·하이픈 slug(최대 80자), 세 개의 최상위 카테고리, 하위 경로 최대 5단계로 저장한다. 기존 편집 가능한 경로에는 호환 규칙이 있다. 서버는 제목(최대 160자), 태그(최대 20개, 각 48자), 본문(250,000바이트), 참조 이미지(PNG/JPEG/GIF/WebP, 개별 2,000,000바이트, 합계 2,900,000바이트)를 검증한다. 첨부는 글 옆 `media/<slug>/<hash>.<ext>`에 저장한다. 메타데이터는 기존 필드를 보존하고 title/tags/created/modified를 갱신한다. `draft: true`는 Quartz 빌드에서 제외된다. 공개 Git에 커밋되면 비공개가 아니다.

## W04 목표

| 필드 | 규칙 |
| --- | --- |
| title | 필수 문자열, 1~160자 |
| description | 새 글 권장, 본문 요약 160자 이내 |
| type | 새 글 필수: concept, technical-note, tutorial, experiment, paper-review, research-note, writeup, project, journal |
| status | 선택: working, reviewed, maintained. 문서 성숙도일 뿐 배포 상태 아님 |
| created / modified / published | ISO YYYY-MM-DD, 수정일은 생성일 이상; 발행일은 최초 실제 공개 기준으로 결정 |
| tags | 선택 문자열 목록, 기존 서버 한도 유지 |
| draft | Boolean. true는 공개 렌더 제외. 비공개 보장 아님 |
| listing | Boolean. 인덱스 페이지 true, 일반 글 false 또는 생략 |
| aliases | 이전 경로의 호환용 slug; 예약·중복·순환 금지 |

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
