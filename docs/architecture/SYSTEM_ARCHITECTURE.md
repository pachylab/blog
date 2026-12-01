# 시스템 아키텍처

## 현재 구현 (기준 SHA)

- `content/`의 Markdown과 참조 이미지 → Quartz 4.5.2 → 정적 HTML, 검색 인덱스, RSS, 사이트맵. `quartz.config.ts`, `quartz.layout.ts`.
- Preview: `codex/mvp` → Actions verify → Vercel CLI 또는 프로젝트 Deployments API → 기존 Preview alias → 원격 Chromium 검사. noindex는 보안 경계가 아니다.
- 운영 현재: `v4` → GitHub Pages. 개발 브랜치에는 보호 PR, release-check, 동일 SHA 배포를 위한 운영 후보가 존재하지만 아직 적용되지 않았다.
- 웹 CMS: `api/admin.js` → `tools/web/auth.mjs` / `content.mjs` / `publication.mjs` / `review.mjs`. GitHub App 사용자 OAuth, 서버 측 인증·검증, 단일 Git 커밋 또는 검토 PR. 별도 데이터베이스 없음.
- `tools/editor/`는 개발 체크아웃의 파일과 로컬 Git을 사용하는 루프백 편집기다.

Preview와 Production의 Git 브랜치·호스트·세션 경계를 [인증](AUTHENTICATION.md) 및 [배포](../operations/DEPLOYMENT.md)에서 정의한다.

## 목표 (W04 이후)

온라인 CMS, 로컬 편집기, Quartz의 검색·탐색 및 검증기에서 분류 레지스트리와 문서 스키마를 공유한다. 표시 이름은 기존 저장 경로와 독립적으로 관리한다. 이 단계는 기존 도구와 배포 환경을 사용한다.
