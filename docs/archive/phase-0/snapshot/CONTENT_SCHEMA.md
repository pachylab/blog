# 콘텐츠 스키마

상태 **RECONSTRUCTED**.

게시 단위는 UTF-8 Markdown과 명시적으로 승인된 상대 경로 첨부파일이다. 새 문서는 고유한 안정 경로와 `title`을 사용한다. 날짜를 지정할 경우 `created`, `modified`, `published`에 ISO 날짜를 사용한다. `draft: true`는 Quartz에서 제외된다. 내부 링크는 실제 빌드된 대상 또는 검증된 별칭에 연결한다.

이전 전후에 파일별 SHA-256, 경로, 소유 저장소, 첨부 참조, URL을 대조한다. 초안, 메타 파일, 비공개 자료, 과거 삭제 자료, Git bundle은 공개 이전 대상에서 제외한다.
