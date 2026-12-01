export const adminPage = `<!doctype html>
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
    <title>Pachylab 글 편집기</title>
    <link rel="stylesheet" href="/admin/admin.css" />
    <script src="/admin/admin.js" type="module"></script>
  </head>
  <body>
    <header>
      <a class="brand" href="/blog/">Pachylab</a>
      <span>글 편집기</span>
      <button type="button" id="logout" hidden>로그아웃</button>
    </header>
    <main>
      <p id="status" role="status" aria-live="polite"></p>
      <section id="login">
        <h1>관리자 로그인</h1>
        <p id="notice">로그인 설정을 확인하는 중입니다.</p>
        <a id="github-login" href="/api/admin?action=login" hidden>GitHub로 로그인</a>
      </section>
      <section id="workspace" hidden aria-label="글 편집">
        <div class="toolbar">
          <label
            >카테고리별 조회
            <select id="filter-category">
              <option value="all">전체</option>
            </select>
          </label>
          <label>글 검색 <input id="query" type="search" placeholder="제목 또는 경로" /></label>
          <button type="button" id="new-note">새 글</button>
        </div>
        <label class="note-picker"
          >저장된 글
          <select id="notes">
            <option value="">글 선택</option>
          </select>
        </label>
        <form id="note-form">
          <fieldset id="editor-fields">
            <label>제목 <input id="title" required maxlength="160" /></label>
            <div class="fields">
              <label
                >카테고리
                <select id="category">
                  <option value="physical-ai">Physical AI</option>
                  <option value="journal">Journal</option>
                  <option value="wiki">Wiki</option>
                </select>
              </label>
              <label
                >URL 이름 <input id="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="80" required
              /></label>
              <label>태그 <input id="tags" placeholder="robotics, 제어" /></label>
            </div>
            <p id="current-path" hidden></p>
            <div class="panes">
              <label>Markdown <textarea id="markdown" rows="18"></textarea></label>
              <div class="preview">
                <h2>미리보기</h2>
                <iframe id="preview" title="Markdown 미리보기" sandbox></iframe>
              </div>
            </div>
            <div class="actions">
              <label
                >이미지 첨부
                <input type="file" id="image" accept="image/png,image/jpeg,image/gif,image/webp" />
              </label>
              <button type="button" id="refresh-preview">미리보기 갱신</button>
              <button type="button" id="draft">이 탭에 임시 저장</button>
              <button type="submit" id="commit">미리보기에 발행</button>
            </div>
          </fieldset>
        </form>
        <section id="publication" aria-labelledby="publication-title" hidden>
          <h2 id="publication-title">발행 상태</h2>
          <p id="publish-status" aria-live="polite"></p>
          <p id="publish-sha"></p>
          <a id="actions-link" hidden>GitHub Actions</a>
          <a id="published-link" hidden>발행한 글 열기</a>
          <button type="button" id="check-publication">상태 새로고침</button>
        </section>
      </section>
    </main>
  </body>
</html>
`
