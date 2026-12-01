# Quartz 기준 실측

상태 **RECONSTRUCTED**. 기존 baseline 파일이나 원본 작업 계획서·감사 첨부를 찾을 수 없어 현재 요청과 독립 실측으로 작성했다. 이전 설정 보고의 17개 Markdown과 30개 출력은 재현했다. 이전 2.22초와 244,020 KiB는 참고값이며 아래 수치는 새 측정이다. 이전 감사 수치와 판단은 원본이 없어 대조할 수 없었다.

## ENV-02

게시된 `pachylab-blog-dev`의 새 인스턴스는 **NOT_VERIFIED**. 이전 설정 때와 동일한 Cloud 인스턴스 ID와 구성 버전이 관측됐고 이전 작업 폴더가 남아 있었다. 이번 턴에서 별도 빈 도구 경로에 체크섬 검증 설치를 수행했다. Node 22.16.0, npm 10.9.2, Git 2.56.1, Python 3.12.14, GNU Time 1.9, Playwright 1.58.2, 시스템 Chromium 156.0.8078.79, Git checkout, 기존 lockfile 기반 npm ci, 빌드, 로컬 HTTP 및 headless는 **PASS**다.

## W00-D

운영 기준 detached checkout에서 `npm ci` 491개 설치와 전체 빌드(17개 입력, 30개 출력), 로컬 HTTP 200과 Chromium의 홈 제목 확인은 **PASS**. `npm run check`는 TypeScript 단계를 통과한 뒤 `content/index.md` Prettier 검사에서 **FAIL**. `npm test`는 0으로 종료했으나 발견된 테스트는 **0건**이다.

날짜 경고는 이전 checkout의 실제 `birthtimeMs=0`과 일치한다. 기준 플러그인은 날짜 front matter가 없을 때 created 값을 filesystem birthtime에서 가져오며 epoch 0을 유효하지 않다고 처리하고 빌드 시각으로 대체한다. 원본 checkout의 Git modified 타임스탬프는 정상이고 독립 clone에서는 birthtime이 0이 아니어서 경고가 나타나지 않았다. 생성일 fallback은 저장소 체크아웃 환경에 따라 달라진다.

Chromium fixture에서 Markdown, Shiki 구문 강조, KaTeX DOM, 위키 링크, 백링크, 검색, 데스크톱 목차, 390px 모바일 overflow·목차 숨김, 로컬 PNG 이미지는 **PASS**. 위키 링크는 깨진 링크 제거 옵션 때문에 같은 폴더의 짧은 `[[target]]` 표기가 제거됐다. 경로를 명시한 `[[probe/target]]`와 Quartz의 serve-handler를 사용한 재시험에서 링크 탐색과 백링크가 통과했다. Mermaid 렌더링과 Google Fonts는 Cloud 터널 차단으로 **BLOCKED**, KaTeX CDN 스타일 및 복사 스크립트는 Chromium 인증서 오류로 **BLOCKED**다. KaTeX HTML 생성은 확인했으며 CDN 스타일과 복사 동작은 미확인이다.

[브라우저 결과와 외부 요청](baseline/browser.json) · [감사와 수정 우선순위](baseline/audit.md)
브라우저 캡처는 작업공간의 `/workspace/work/phase0/evidence/`에 보관했다. `desktop.png`(1440×1000), `mobile.png`(390×844), `backlinks.png`(1440×1000)이다.

### 성능

각 조건에서 연속 3회 실행했다. 0개 추가는 Git checkout의 content, 합성 시나리오는 격리 입력 디렉터리의 기존 Markdown 17개와 서로 링크된 코드·수식 포함 합성 노트다. 합성 입력은 Git 메타데이터 없이 읽었다. npm 및 Quartz 시작 시간을 포함한다.

| 추가 Markdown | 초 중앙값 / 최대 | 최대 peak RSS KiB | 출력 바이트 | 출력 파일 |
|---:|---:|---:|---:|---:|
| 0 | 3.57 / 5.50 | 245,220 | 711,411 | 30 |
| 100 | 4.32 / 4.57 | 297,668 | 5,503,200 | 131 |
| 500 | 11.18 / 12.02 | 967,084 | 24,588,020 | 531 |
| 1,000 | 18.25 / 20.24 | 1,240,716 | 48,444,058 | 1,031 |

[회차별 GNU Time 및 디스크 용량](baseline/performance.csv)

cgroup CPU quota는 4코어, 메모리 한도는 16 GiB였다. cgroup 마운트는 읽기 전용이고 사용자 systemd scope가 없어 메모리 하드캡을 따로 적용할 수 없다. 단일 CPU affinity에서 기준 빌드 1회는 PASS(5.54초, peak RSS 243,008 KiB)였다. CPU와 메모리를 함께 제한하는 저사양 검증은 **NOT_RUN**이다.

## W00-E

[콘텐츠 참조·URL·백업 복구와 Security 이전 계획](baseline/security-migration.md)
