# 콘텐츠 및 URL 이전 계획

W04는 물리 이동 없이 논리 분류를 변경한다. 기준 개발 SHA `301446fcf941411212d9e0337a2659486e277938`의 추적 콘텐츠 18개를 [manifest](../verification/w02-content-baseline.tsv)에 고정했다. 기존 운영 17개 경로는 [기존 URL 표](../baseline/url-map.csv)에 있다. Preview에는 Physical AI 인덱스가 추가됐다.

1. W04 시작 시 최신 운영·개발 SHA 및 전체 콘텐츠/첨부/URL/링크 manifest를 다시 생성한다. 작업 중 실제 CMS 글이 늘어날 수 있다.
2. `wiki`는 기존 URL을 유지하고 UI만 Knowledge Base로 표시한다. Security는 최상위 `security/`를 새 정규 경로로 설계하되 기존 인덱스 5개는 먼저 보존한다. 매핑과 대상 내용의 동등성을 검증하고 Quartz 별칭 또는 호환 안내 페이지 중 실제 HTTP 동작이 입증된 방식을 선택한다. 원문 삭제는 승인 전 금지.
3. Journal, About, 기존 홈, Physical AI, CS/Platforms/Tools 경로를 유지한다. 새 Projects는 콘텐츠 작성 시 생성한다.
4. 이동되는 파일의 상대 이미지, 위키 링크, 앵커, 검색·RSS·사이트맵·canonical을 함께 검증한다. 같은 경로 충돌, 중복 canonical, 끊어진 링크, 무한 리디렉션, 태그 URL 회귀를 금지한다.
5. 원본 Git blob 및 SHA-256, 파일별 매핑, 전후 공개 경로의 응답 및 본문/대상 일치, 독립 복구 결과를 저장한다. 이번 단계에서는 실제 이동을 하지 않는다.

아래는 W02에서 검토했던 향후 선택지다. 현재 Security 메뉴는 기존 첫 열 주소를 직접 사용한다.

| 기존 경로 (blog 아래)  | 새 정규 경로 후보             |
| ---------------------- | ----------------------------- |
| wiki/security/         | security/                     |
| wiki/security/pwn/     | security/binary-exploitation/ |
| wiki/security/re/      | security/reverse-engineering/ |
| wiki/security/malware/ | security/malware-analysis/    |
| wiki/security/dfir/    | security/digital-forensics/   |

콘텐츠 이전 목적지가 별도 저장소일 경우 별도 사용자 승인을 요구한다. 기존 저장소 이름 또는 운영 도메인은 변경하지 않는다.

About에는 이전 감사에서 대상을 찾지 못한 `maps/*` 위키 링크가 6개 있다. W04-E에서 6개 모두 해당 경로의 실제 파일이 없음을 확인했다. 원문과 기존 렌더링을 보존한다. 내부 링크 검사기는 About의 기존 6개 표기만 개별 허용하며 새로 끊긴 링크는 보고한다. [기존 참조 목록](../baseline/references.csv)

수집기는 원본·발행 상대 경로, SHA-256, 소스·카테고리와 리비전을 기록한다. W03에서 추가한 글·이미지를 포함한 검증 결과는 [작업 원장](../../WORK_LEDGER.md)에 있다. About의 여섯 `maps/*` 참조에는 실제 대상 파일이 없다. 다섯 분야는 기존 분류 페이지에서 탐색할 수 있으며 Cryptography에 대응하는 글은 아직 없다.
