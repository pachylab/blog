# 프로젝트 기준

상태 **RECONSTRUCTED**. 이번 요청과 이전 환경 설정 보고를 바탕으로 작성했다.

최우선 목표는 Quartz 4.5.2를 재사용하는 무추가비용 Physical AI 블로그의 첫 실사용 환경이다. Quartz 기준 커밋 `d25a6eabf96751ffca56f8a8139272def7a65041`은 운영 기준의 조상으로 확인했다. 이전 작업 커밋 `e5c9544134c3e5a45a719f48ab9e6af9648766bf` 및 원격 작업 브랜치는 조회되지 않았다.

대상 이름은 `pachylab/PhysicalAI`와 `pachylab/security`다. GitHub에서 확인된 이름은 `pachylab/Physical_AI`이며 저장소 크기는 0, 기본 브랜치 표기는 `main`이다. 공개 HTTPS 조회에 표시된 HEAD가 없었다. 두 목표 이름은 GitHub API에서 404였으며 접근 가용성은 별도 확인이 필요하다.

## 2026-12-01 JST 보완 검증

GitHub 운영 저장소 ID는 `1247492506`이며 `v4`와 `origin/v4`는 운영 기준 SHA를 유지했다. 현재 공개 `pachylab/Physical_AI`는 ID `1478497180`이다. 이름과 ID 양방향 조회가 일치했고 공개 ref는 0개였다. 과거 `KANT-Physical-AI`의 동일 ID는 확인되지 않았다. 선행 문서의 `PhysicalAI`와 이번 요청이 언급한 `Physical-AI`는 서로 다른 후보로 보존한다. 승인된 이름 및 Security 이전 목적지는 확인이 필요하다.

기존 bundle과 공개 branch 3개를 담은 새 bundle을 독립 복원해 운영 SHA, ref, 콘텐츠 및 파일 무결성을 확인했다. 공식 Quartz serve와 제한된 외부 네트워크의 브라우저 조건을 대조했다. G0는 미충족이다. 최초 문서 원본 비교, 새 Cloud 인스턴스 검증, Prettier, 실 CDN·운영 URL 및 목적지 확인이 남았다. 보완 검증 원본은 로컬 감사 커밋 `a385f712bc692f8a71bc78253d048ff527bec510`에 있다.

## MVP 우선

Quartz 4.5.2로 기존 콘텐츠와 URL을 유지하면서 읽기, 작성, 발행을 우선한다. `codex/mvp`가 개발 브랜치이고 `v4`는 운영 브랜치다. G0는 품질관리 기록으로 유지하고 출시에는 별도 MVP-GATE를 적용한다. [MVP 실행 및 출시 조건](docs/MVP.md)
