# SEC01-I High 등급 보안 패치 후보 검증

2026-12-02 KST: [후보 검증 실행](https://github.com/pachylab/blog/actions/runs/46790346447), 기준 커밋 `829e50fdade6e7505fab44782dc8759780f17535`. deployment와 blog 작업 모두 PASS.

- Production 배포 의존성: High 5개에서 0개로 감소, 전체 감사 결과 0개. API 관련 간접 의존성의 범위 제한 override만 적용한다.
- Preview 전체 배포 의존성: 41개에서 38개(Critical 1, High 22, Moderate 15)로 감소. CLI 잔존 위험은 별도 보완 대상이다.
- 블로그 본체: High 2개에서 0개, 전체 8개에서 6개(Moderate 2, Low 4)로 감소. sharp 0.35.6 및 toml 5.0.1의 호환성을 검증했다.
- Production 최소 설치 119개, 라우팅 규칙 10개 일치, API 로딩 및 정상 압축·해제, Preview 설치 및 라우팅 검증 PASS.
- 이미지 처리 및 TOML 파싱, 콘텐츠 19개, 자동 테스트 142개, 양쪽 빌드 206개 파일 생성 PASS.
- 후보 lockfile과 재구성 파일의 SHA-256을 각각 대조하여 정확히 일치함을 확인했다. 두 manifest와 두 lockfile을 통합 브랜치에 반영한다.
- 실제 반영 커밋의 CI 재검증, Preview 잔존 위험 및 공급자 연동 검증은 별도 판정 대상이다. 운영 보안 출시 게이트는 아직 미충족이며 운영 배포·DNS·인증 설정은 변경하지 않는다.

## 검증 lockfile SHA-256

- 블로그: `ca06132fc43f70fb8fab2e080344f180103afedf55e9b538ef2e569e3b8affe1`
- 배포: `ac04563e4f1a0055ed54511eaa9faa823358e8bf2a9129536cdf00ff9e601af2`
