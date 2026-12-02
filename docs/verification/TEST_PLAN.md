# 테스트 계획

기준 실행: [Actions 46650850625](https://github.com/pachylab/blog/actions/runs/46650850625), SHA `301446fcf941411212d9e0337a2659486e277938`, 96 테스트 PASS, 원격 Chromium 및 배포 PASS. 이는 W02 후보 SHA 테스트가 아니다.

검증 명령: Node 22.16.0, npm 10.9.2, `npm ci`, `npm run check`, `npm test`, `npm run web:pages`, `npm run web:build`. 원격은 해당 SHA의 Actions verify/deploy-preview/remote-browser 실행을 사용한다.

W03은 실제 로그인 세션에서 저장/발행/수정/로그아웃; W04는 공통 분류, metadata 왕복, 이전 URL과 링크, 검색, 초안 제외; W05는 실제 장문 및 여러 화면폭, 키보드/대비/모바일/다크모드; W07은 성능·보안·접근성·SEO·복구. 각 검증은 기대 결과, 실제 결과, 환경, SHA, 오류/미실행, 증거 링크를 포함한다.

실제 검증과 모의 API, 사용자 확인을 구별하며 테스트를 수행하지 않은 변경에 기존 성공 결과를 승계하지 않는다.
