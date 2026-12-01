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

로컬 읽기 사이트는 http://localhost:4174/blog/ 에서 확인합니다. 로컬 편집기는 `codex/mvp`에서 `npm run editor`를 실행한 뒤 같은 컴퓨터의 http://127.0.0.1:4173/ 에서 엽니다. 운영과 Preview에서 글을 발행할 때는 [발행 절차](docs/operations/PUBLISHING.md)를 따릅니다.

개발 규칙은 [AGENTS.md](AGENTS.md), 결정과 제약은 [PROJECT_MEMORY.md](PROJECT_MEMORY.md), 작업 상태는 [WORK_LEDGER.md](WORK_LEDGER.md), 현행 구현과 후속 명세는 [문서 색인](docs/README.md)에서 확인합니다.
