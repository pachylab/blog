# Pachylab Blog

Physical AI, Security 및 컴퓨터 과학의 기술 문서와 연구 기록을 관리하는 Quartz 4.5.2 기반 블로그입니다.

- [운영 블로그](https://pachylab.github.io/blog/): GitHub Pages, `v4`.
- [개발 Preview](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/blog/): `codex/mvp`.
- [Preview 관리자](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/api/admin).
- [편집기 체험](https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app/admin-demo).

## 개발 시작

Node.js 22.16.0, npm 10.9.2 기준. 저장소를 체크아웃한 후 실행합니다.

```bash
npm ci
npm run check
npm test
npm run serve -- --baseDir /blog --port 4174 --wsPort 4175
```

로컬 읽기 사이트는 http://localhost:4174/blog/ 에서 확인합니다. `npm run editor`는 별도 루프백 편집기입니다. 운영과 Preview의 실제 발행은 [발행 절차](docs/operations/PUBLISHING.md)를 따릅니다.

개발 규칙은 [AGENTS.md](AGENTS.md), 결정과 제약은 [PROJECT_MEMORY.md](PROJECT_MEMORY.md), 작업 상태는 [WORK_LEDGER.md](WORK_LEDGER.md), 명세의 진입점은 [문서 색인](docs/README.md)입니다. 이 개편은 W02의 설계 후보이며 아직 기능 변경이나 운영 출시를 의미하지 않습니다.
