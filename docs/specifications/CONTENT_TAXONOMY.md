# 콘텐츠 분류 체계

상태: W02 설계 후보. W04에서 구현·검증한다.

주제는 경로, 문서 형식은 `type`, 교차 주제는 `tags`로 표현한다. 공개 메뉴와 CMS가 동일한 레지스트리를 사용해야 한다. 기존 `wiki` 경로는 Knowledge Base로 표시한다.

| 최상위 경로   | 화면 이름      | 대표 하위 분류                                                                                                                                                                                                                                                              |
| ------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `physical-ai` | Physical AI    | robotics/kinematics, robotics/dynamics, robotics/manipulation, robotics/mobile-robots, robotics/drones, control-systems, perception/computer-vision, perception/sensor-fusion, perception/slam, planning-navigation, robot-learning/vla, ros2, simulation, embedded-systems |
| `security`    | Security       | binary-exploitation, reverse-engineering, malware-analysis, digital-forensics, vulnerability-research, firmware-iot, wireless-security, network-security                                                                                                                    |
| `wiki`        | Knowledge Base | mathematics/linear-algebra, mathematics/calculus, mathematics/probability-statistics, mathematics/optimization, physics, mechanical-engineering, cs, programming, platforms, tools                                                                                          |
| `projects`    | Projects       | robotics, security, software                                                                                                                                                                                                                                                |
| `journal`     | Journal        | YYYY                                                                                                                                                                                                                                                                        |

About은 고정 페이지다. 하위 분류는 실제 글을 작성할 때 추가한다. `papers`와 `maps`의 별도 메뉴는 만들 계획이 없다. About의 기존 `maps/*` 링크는 [이전 명세](CONTENT_MIGRATION.md)에서 다룬다. 논문 분석은 주제 아래 `paper-review`로 기록한다.

공통 개념은 Wiki 한 곳에 두고 해당 분야의 원리·실험·프로젝트에서 링크한다. 날짜 기반 작업 기록은 Journal에서 관리한다. 분류 변경은 기존 URL 및 검색 호환성을 [이전 명세](CONTENT_MIGRATION.md)로 확인한다.

W04 수용 기준: 서버 검증, 온라인 및 로컬 편집기, 탐색·홈·검색·관련 글이 같은 정규 ID와 라벨을 참조한다. 등록하지 않은 최상위 분류와 경로 충돌을 거부한다.
