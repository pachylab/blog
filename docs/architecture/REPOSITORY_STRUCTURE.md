# 저장소 및 브랜치 구조

| 경로/브랜치                                       | 역할                                                             |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `content/`                                        | 공개 문서 및 첨부; 별도 비공개 저장소 대체 불가                  |
| `content-registry.json`, `tools/content/`         | 승인된 소스·논리 분류, 문서 스키마, 원문 검증과 Quartz 입력 수집 |
| `quartz/`, `quartz.config.ts`, `quartz.layout.ts` | 렌더러, 플러그인, 레이아웃                                       |
| `api/`, `tools/web/`                              | 온라인 CMS, 배포 및 검증                                         |
| `tools/editor/`                                   | 로컬 편집기                                                      |
| `tests/`                                          | 기능 회귀 테스트                                                 |
| `docs/`                                           | 비실행 개발 명세 및 운영 지침; Quartz 공개 콘텐츠 입력 아님      |
| `v4`                                              | 기존 운영; 변경 승인 필요                                        |
| `codex/mvp`                                       | 통합 개발 및 자동 Preview                                        |
| `codex/w02-documentation`                         | 문서 정비 검토용 후보; 직접 배포 없음                            |
| `codex/publish/<id>`                              | 운영 CMS의 검토 PR용 브랜치 후보; 운영 승인 이후                 |

브랜치 변경 시 기준 SHA와 diff를 확인한다. 운영 변경·원격 push·PR은 [작업 규칙](../../AGENTS.md)을 따른다.
