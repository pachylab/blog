export function renderAdminPage({ demo = false, production = false } = {}) {
  const blog = production ? "https://pachylab.github.io/blog/" : "/blog/"
  return `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
    />
    <link rel="icon" href="/blog/favicon.ico" />
    <title>Pachylab ${demo ? "편집기 체험" : "글 편집기"}</title>
    <link rel="stylesheet" href="/admin/admin.css" />
    <script src="/admin/${demo ? "demo" : "admin"}.js" type="module"></script>
  </head>
  <body>
    <header class="site-header">
      <a class="brand" href="${blog}">Pachylab</a>
      <span>${demo ? "편집기 체험" : "글 편집기"}</span>
      <a class="blog-link" href="${blog}">공개 블로그</a>
      <button type="button" id="logout" hidden>로그아웃</button>
    </header>
    <main>
      <p id="status" role="status" aria-live="polite"></p>
      ${demo ? '<p class="demo-banner">편집기 체험 · 예제와 이 탭에 저장한 임시 글만 사용할 수 있습니다. GitHub 저장과 발행은 비활성화되어 있습니다.</p>' : ""}
      <section id="login" ${demo ? "hidden" : ""}>
        <h1>관리자 로그인</h1>
        <p id="notice">로그인 설정을 확인하는 중입니다.</p>
        <a id="github-login" href="/api/admin?action=login" hidden>GitHub로 로그인</a>
        <a id="installation-settings" href="https://github.com/settings/installations" hidden>GitHub App 설치 설정</a>
        ${production ? "" : '<a class="button-link" href="/admin-demo">편집기 체험</a>'}
      </section>
      <section id="workspace" hidden aria-label="글 편집">
        <aside class="dashboard" aria-labelledby="dashboard-title">
          <div class="dashboard-top">
            <h1 id="dashboard-title">게시글</h1>
            <button type="button" id="new-note">새 글</button>
          </div>
          <label>제목 및 내용 검색 <input id="query" type="search" maxlength="160" /></label>
          <label>카테고리
            <select id="filter-category">
              <option value="all">전체</option>
            </select>
          </label>
          <p id="list-status" class="muted" aria-live="polite"></p>
          <ul id="notes" aria-label="최근 수정순 게시글"></ul>
        </aside>
        <div class="writing">
          <form id="note-form">
            <fieldset id="editor-fields">
              <legend id="editor-heading">새 글 작성</legend>
              <label>제목 <input id="title" required maxlength="160" /></label>
              <div class="fields">
                <label>카테고리
                  <select id="category">
                    <option value="physical-ai">Physical AI</option>
                    <option value="journal">Journal</option>
                    <option value="wiki">Wiki</option>
                  </select>
                </label>
                <label>하위 카테고리
                  <input id="subcategory" list="subcategories" maxlength="100" placeholder="예: sensors/vision" />
                  <datalist id="subcategories"></datalist>
                </label>
                <label>URL 이름
                  <input id="slug" pattern="(?!(?:index)$)[a-z0-9]+(?:-[a-z0-9]+)*" maxlength="80" required placeholder="예: robot-control" />
                </label>
                <label>태그 <input id="tags" placeholder="robotics, 제어" /></label>
              </div>
              <p id="current-path" class="muted" hidden></p>
              <div class="view-tools">
                <div class="view-buttons" role="group" aria-label="편집 화면">
                  <button type="button" data-view="edit">편집</button>
                  <button type="button" data-view="split">나란히</button>
                  <button type="button" data-view="preview">미리보기</button>
                </div>
                <span id="preview-status" class="muted" role="status"></span>
              </div>
              <div class="panes" id="panes">
                <div id="source-pane">
                  <div class="markdown-tools" role="group" aria-label="Markdown 도구">
                    <button type="button" data-insert="heading">제목</button>
                    <button type="button" data-insert="list">목록</button>
                    <button type="button" data-insert="table">표</button>
                    <button type="button" data-insert="link">링크</button>
                    <label class="code-language">코드 언어
                      <select id="code-language">
                        <option>javascript</option><option>typescript</option><option>python</option>
                        <option>bash</option><option>json</option><option>cpp</option><option>rust</option>
                        <option>yaml</option><option>text</option>
                      </select>
                    </label>
                    <button type="button" data-insert="code">코드 삽입</button>
                    <button type="button" data-insert="math">수식</button>
                    <button type="button" data-insert="mermaid">Mermaid</button>
                  </div>
                  <label>Markdown
                    <textarea id="markdown" rows="19" spellcheck="false" aria-describedby="image-help"></textarea>
                  </label>
                </div>
                <div class="preview" id="preview-pane">
                  <iframe src="/admin-frame" id="preview" title="Markdown 미리보기" sandbox="allow-scripts"></iframe>
                </div>
              </div>
              <div class="actions">
                <label class="file-label">이미지 첨부
                  <input type="file" id="image" accept="image/png,image/jpeg,image/gif,image/webp" multiple aria-describedby="image-help" />
                </label>
                <button type="button" id="remove-images" hidden>추가한 이미지 제거</button>
                <span id="image-help" class="muted">편집기에 이미지를 끌어 놓거나 붙여넣을 수 있습니다.</span>
              </div>
              <div class="actions draft-actions">
                <button type="button" id="draft">지금 임시 저장</button>
                <button type="button" id="export-draft">임시 글 다운로드</button>
                <button type="button" id="discard-draft" hidden>임시 글 삭제</button>
                <span id="draft-status" class="muted" aria-live="polite"></span>
              </div>
              <div id="conflict" class="conflict" hidden>
                <p>GitHub에 새 버전이 있습니다. 이 글을 보존한 상태에서 최신 내용을 확인하고 병합하세요.</p>
                <button type="button" id="review-conflict">GitHub 버전 비교</button>
                <label id="latest-panel" hidden>GitHub 최신 Markdown
                  <textarea id="latest-markdown" rows="8" readonly spellcheck="false"></textarea>
                </label>
                <button type="button" id="resolve-conflict" hidden>병합한 뒤 최신 버전으로 저장 기준 변경</button>
              </div>
              <div class="actions publish-actions">
                <button type="submit" id="commit" ${demo ? "disabled" : ""}>${production ? "운영 발행 검토 요청" : "GitHub 저장 및 발행 요청"}</button>
                ${demo ? "" : `<span class="muted">${production ? "글과 이미지를 공개 GitHub 검토 요청에 올립니다. 검사와 병합 후 운영 사이트에 발행됩니다." : "저장하면 공개 개발 브랜치에 커밋하고 미리보기 발행을 요청합니다."}</span>`}
              </div>
            </fieldset>
          </form>
          <section id="publication" aria-labelledby="publication-title" hidden>
            <h2 id="publication-title">발행 상태</h2>
            <p id="publish-status" aria-live="polite"></p>
            <p id="publish-sha" class="muted"></p>
            <div class="actions">
              <a id="review-link" hidden>GitHub 검토 요청</a>
              <a id="actions-link" hidden>GitHub Actions</a>
              <a id="deployment-link" hidden>Vercel 배포 확인</a>
              <a id="published-link" hidden>발행한 글 열기</a>
              <button type="button" id="check-publication">상태 새로고침</button>
            </div>
          </section>
        </div>
      </section>
    </main>
  </body>
</html>
`
}
