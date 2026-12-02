# W00-E 콘텐츠 이전 및 보관

## 공개 기준과 링크

운영 SHA에서 Markdown 17개가 검색 인덱스에 포함됐고 현재 `content/`에 추적된 첨부파일은 0개다. Markdown 원본의 위키 링크 18개 중 12개 대상은 출력 인덱스에 존재했다. 나머지 여섯 개는 About의 `maps/` 참조다. 이미지 및 Markdown 링크 문법으로 작성된 참조는 현행 원본에 없었다. 별도 이미지 검증은 격리된 fixture에서 수행했다.

- [SHA-256 manifest](content.sha256)
- [참조 목록](references.csv)
- [운영 구성 URL과 제안 경로](url-map.csv)

URL의 현재 값은 기준 설정과 로컬 출력에서 파생했다. 공개 Pages 요청은 Cloud 프록시에서 차단돼 실제 응답은 확인하지 못했다. 제안 경로는 경로 보존을 기본으로 하며 신규 호스트와 소유 저장소 결정 후 확정한다.

About의 여섯 항목은 실브라우저에서 일반 텍스트로 확인했다. `4c6ce6e` 트리에는 기존 지도 파일 6개가 있었고 운영 기준에서 제거됐다. 아래 후보는 주제별 현재 경로다. 의미와 편집 승인 확인 후 연결하거나 항목을 일반 텍스트로 유지한다.

| 기존 참조 | 현재 후보 경로 |
|---|---|
| `maps/pwn` | `/wiki/security/pwn/` |
| `maps/re` | `/wiki/security/re/` |
| `maps/malware` | `/wiki/security/malware/` |
| `maps/dfir` | `/wiki/security/dfir/` |
| `maps/crypto` | 대응 경로 없음. 공개 승인된 새 인덱스가 생길 때까지 일반 텍스트 유지 |
| `maps/cs` | `/wiki/cs/` |

## 보관과 복구

현재 checkout에 있는 전체 ref의 도달 가능한 이력을 Git bundle로 보관했다. 원격의 별도 Dependabot ref 두 개는 이 백업 범위 밖이다. `git bundle verify`, 독립 clone 및 detached checkout, `git fsck --full`, SHA-256 manifest 비교를 통과했다. 복구 HEAD는 운영 기준 SHA이며 이력 커밋 1,647개와 추적 파일 210개의 내용 일치를 확인했다. 로컬 이력에는 `content/` 경로 2,073개가 나타났다. 이 숫자는 경로의 합집합이다.

bundle은 권한 0600인 비공개 작업경로 `/workspace/work/phase0/backup/blog.bundle`에 있다. SHA-256은 `3de98eae9a77c084cbd1a754a2f21b5c43cbb4270e3af62b88d1b69bff9cf860`이고 크기는 41,912,409바이트다. 경로는 현재 Cloud 작업공간에 종속된다. 장기 비공개 저장소로의 이전은 수행하지 않았다.

## Security 이전 계획

1. 대상 저장소 접근과 공개 범위를 확인한다. `pachylab/security`는 현재 GitHub API 404로 접근을 확인할 수 없다. `Physical_AI`의 이름과 빈 기본 ref 상태는 별도로 기록한다.
2. 운영 기준의 `wiki/security/` 페이지 다섯 개를 첫 검토 대상으로 지정한다. 공통 홈페이지, About, CS, 플랫폼, 저널은 소유자를 확인한 후 분류한다. 과거 삭제 자료는 공개 이전 대상에서 제외한다.
3. 승인 목록에 있는 Markdown과 실제 사용 첨부파일만 새 스테이징 트리에 복사한다. 상대 링크, 제목, 태그, 날짜, 공개 여부를 점검한다. 원본 manifest와 복사 SHA-256을 대조하고 변환이 필요한 파일은 변경 사유를 기록한다.
4. 현재 사이트를 보존하면서 신규 경로와 링크를 isolated Quartz 빌드에서 검증한다. 링크 대상·첨부·검색과 모바일을 확인하고 운영 측 별칭이나 리디렉션은 경로 승인 후 별도 작업으로 처리한다.
5. 공개 저장소에 복사하기 전에 입력 목록에 bundle, 역사 목록, 숨김 파일, 비공개 메모와 삭제 자료가 없는지 확인한다. 원격 반영은 별도 승인 이후에만 수행한다.
