# SEC01-H 배포 의존성 분리 검증

2026-12-02 KST: [분리 후보 검증](https://github.com/pachylab/blog/actions/runs/46788176726) PASS. 검증 대상은 `35dce5fb953ddd876bf52ef7fe34c30fc115c9d4`이다.

- Production 설치 범위는 API 클라이언트와 라우팅 모듈로 제한한다. CLI는 Preview에서만 설치한다.
- 기존 lockfile 474개 항목의 버전·무결성 및 의존성 구조는 보존한다. 후보의 355개 항목에서 개발 전용 여부만 변경되었다.
- Production 설치 실측: 패키지 119개, 전체 CLI 미설치, Critical 등급 tar 패키지 미설치, 라우팅 규칙 10개가 Preview와 일치한다.
- Production 감사: 41개(Critical 1, High 25, Moderate 15)에서 5개(High 5)로 감소했다.
- 잔존 High: @vercel/client, @vercel/routing-utils, minimatch, path-to-regexp, tar-fs. 상위 의존성의 연쇄 집계가 포함된다.
- Preview 전체 감사 결과는 41개로 유지된다. 블로그 본체에는 High 2개 등 8개 항목이 남아 있다.
- [이전 패치 재검증](https://github.com/pachylab/blog/actions/runs/46787259943): 142개 테스트 및 두 빌드 PASS. [재감사](https://github.com/pachylab/blog/actions/runs/46787259948)도 완료했다.

후보 결과에 따라 통합 브랜치의 manifest와 lockfile, Production 및 Preview 설치 명령, 보안 감사 범위를 수정한다. 실제 반영 커밋의 재검증 및 공급자 연동 테스트는 별도 판정 대상이다. Preview의 잔존 Critical·High와 Production의 잔존 High를 해소하거나 검증된 예외로 판정하기 전까지 보안 출시 게이트는 미충족이다. 운영 브랜치·배포·DNS는 변경하지 않는다.
