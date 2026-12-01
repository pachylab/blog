# 아키텍처

상태 **RECONSTRUCTED**.

Quartz 4.5.2는 Markdown과 승인된 첨부파일을 읽어 정적 페이지, 검색 인덱스, 피드와 사이트맵을 출력한다. 현재 운영 호스트 기준은 `pachylab.github.io/blog`다. 첫 Physical AI 사이트는 기존 렌더러와 정적 빌드 방식을 재사용한다. 저장소 분리는 게시 입력 경계를 형성하며, 초기 검증은 독립 checkout의 로컬 결과물로 수행한다.

현행 검색은 로컬 생성 인덱스와 브라우저 JS를 사용한다. Google Fonts, KaTeX 및 Mermaid의 외부 의존성은 기준 보고서에서 추적한다. CMS, 유료 런타임, 별도 서버는 첫 단계의 요구 사항에 포함되지 않는다.
