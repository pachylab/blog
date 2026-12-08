import { documentTypes, researchTemplates } from "../content/metadata.mjs"
import typeDefinitions from "../content/document-types.json" with { type: "json" }
import { registry } from "../content/registry.mjs"
import { productionTarget } from "./targets.mjs"

export function renderAdminPage({
  demo = false,
  production = false,
  templates = researchTemplates,
} = {}) {
  const blog = production ? productionTarget.blogOrigin + "/blog/" : "/blog/"
  const demoConfig = demo
    ? JSON.stringify({ registry, documentTypes, researchTemplates: templates }).replaceAll(
        "<",
        "\\u003c",
      )
    : ""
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
    ${demo ? '<script id="demo-content-config" type="application/json">' + demoConfig + "</script>" : ""}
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
      ${demo ? '<p class="demo-banner">편집기 체험 · 예제 글과 템플릿을 이 탭에서 수정할 수 있습니다. GitHub 저장과 발행은 비활성화되어 있습니다.</p>' : ""}
      <section id="login" ${demo ? "hidden" : ""}>
        <h1>관리자 로그인</h1>
        <p id="notice">로그인 설정을 확인하는 중입니다.</p>
        <a id="github-login" href="/api/admin?action=login" hidden>GitHub로 로그인</a>
        <a id="installation-settings" href="https://github.com/settings/installations" hidden>GitHub App 설치 설정</a>
        ${production ? "" : '<a class="button-link" href="/admin-demo">편집기 체험</a>'}
      </section>
      <section id="workspace" data-panel="library" hidden aria-label="글 편집">
        <h1 class="sr-only">글 편집</h1>
        <div class="workspace-switch" role="group" aria-label="작업 화면">
          <button id="show-library" type="button" aria-controls="library" aria-pressed="true">글 목록</button>
          <button id="show-writing" type="button" aria-controls="writing" aria-pressed="false">편집기</button>
        </div>
        <aside id="library" class="dashboard" aria-labelledby="dashboard-title">
          <div class="dashboard-top">
            <h2 id="dashboard-title">게시글</h2>
            <button type="button" id="new-note"><span aria-hidden="true">＋</span> 새 글</button>
          </div>
          <label class="note-search">
            <span class="sr-only">제목 및 내용 검색</span>
            <input id="query" type="search" maxlength="160" placeholder="제목 또는 본문 검색" />
          </label>
          <div class="library-filters">
            <label>
              <span class="sr-only">카테고리 필터</span>
              <select id="filter-category"><option value="all">전체 카테고리</option></select>
            </label>
            <button id="filter-toggle" type="button" aria-controls="list-options" aria-expanded="false">필터 및 정렬</button>
            <div id="list-options" class="fields compact-fields" hidden>
              <label>콘텐츠 소스 <select id="filter-source"><option value="">전체</option></select></label>
              <label>유형 <select id="filter-type"><option value="">전체</option></select></label>
              <label>태그 <input id="filter-tag" type="search" maxlength="48" /></label>
              <label>정렬 <select id="note-order"><option value="modified">최근 수정순</option><option value="created">최근 작성순</option><option value="published">최근 발행순</option><option value="title">제목순</option><option value="order">사용자 지정순</option><option value="category">분류순</option></select></label>
            </div>
          </div>
          <div class="library-results">
            <div class="list-summary">
              <p id="list-status" aria-live="polite">게시글을 불러오는 중…</p>
              <span id="list-order" class="muted"></span>
            </div>
            <ul id="notes" aria-label="공개 게시글 목록"></ul>
            <details id="private-library" ${demo ? "hidden" : ""}>
              <summary>비공개 초안 (${production ? "전용 저장소" : "이 브라우저"})</summary>
              <p class="muted">${production ? "별도 인증이 필요한 비공개 저장소입니다. 공개 블로그에는 발행하지 않습니다." : "이 기기의 브라우저 데이터입니다."}</p>
              <a id="private-login" href="/api/private-auth?action=login" hidden>비공개 저장소 인증</a>
              <ul id="private-notes" aria-label="비공개 초안 목록"></ul>
              <p id="private-status" class="muted" role="status"></p>
            </details>
          </div>
          <div id="bulk-controls" hidden class="compact-fields">
            <p id="selected-notes" class="muted" aria-live="polite"></p>
            <label>선택한 글의 새 분류 <select id="bulk-destination"></select></label>
            <button id="bulk-move" type="button">일괄 이동 검토</button>
            <button id="bulk-clear" type="button">선택 해제</button>
          </div>
          <div class="library-tools">
            <details id="category-tree-panel">
              <summary>분류 트리</summary>
              <ul id="category-tree" class="category-tree"></ul>
            </details>
            <details id="structure-panel" hidden>
              <summary>콘텐츠 구조 관리</summary>
              <p class="muted">숨긴 항목과 미발행 초안은 공개 GitHub에서 열람할 수 있습니다.</p>
              <form id="structure-form" class="compact-fields">
                <label>관리 대상
                  <select id="structure-kind"><option value="category">카테고리</option><option value="source">콘텐츠 소스</option></select>
                </label>
                <label>항목 <select id="structure-item"></select></label>
                <label>고정 ID <input id="structure-id" required maxlength="80" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></label>
                <label>표시 이름 <input id="structure-name" required maxlength="100" /></label>
                <label>설명 <input id="structure-description" maxlength="500" /></label>
                <label>표시 순서 <input id="structure-order" type="number" min="0" step="1" value="10" required /></label>
                <label>저장 경로 <input id="structure-path" required placeholder="content/example" maxlength="250" /></label>
                <label>공개 경로 <input id="structure-url" placeholder="example" maxlength="250" /></label>
                <label id="structure-parent-label">상위 카테고리 <select id="structure-parent"></select></label>
                <label id="structure-source-label">소스 <select id="structure-source"></select></label>
                <label class="inline-control"><input id="structure-enabled" type="checkbox" checked />활성화</label>
                <label class="inline-control" id="structure-nav-label"><input id="structure-nav" type="checkbox" checked />공개 탐색에 표시</label>
                <label class="inline-control" id="structure-publish-label"><input id="structure-publish" type="checkbox" checked />공개 발행 허용</label>
                <label id="structure-access-label">접근 범위 <select id="structure-access"><option value="edit">읽기 및 편집</option><option value="read">읽기</option></select></label>
                <div class="actions">
                  <button type="submit">변경 검토</button>
                  <button type="button" id="structure-up">위로</button>
                  <button type="button" id="structure-down">아래로</button>
                  <button type="button" id="structure-delete">삭제 검토</button>
                  <button type="button" id="structure-refresh">새로고침</button>
                </div>
              </form>
            </details>
          </div>
        </aside>
        <div class="writing" id="writing">
          <div class="writing-top">
            <h2 id="editor-heading" tabindex="-1">새 글 작성</h2>
            <button id="toggle-library" type="button" aria-controls="library" aria-expanded="true">글 목록 숨기기</button>
          </div>
          <details id="template-panel">
            <summary>글 템플릿 관리</summary>
            <p class="muted">${demo ? "체험용 변경은 이 탭에 저장됩니다." : production ? "운영 템플릿은 GitHub 검토 요청이 병합된 뒤 적용됩니다." : "저장하면 공개 GitHub 개발 브랜치의 공용 템플릿이 바뀝니다."} 저장한 템플릿은 문서 메타데이터에서 글에 삽입할 수 있습니다.</p>
            <form id="template-form">
              <fieldset id="template-fields" aria-label="글 템플릿 수정">
                <div class="template-info">
                  <label>템플릿 유형 <select id="template-type">${Object.entries(typeDefinitions)
                    .map(([id, { label }]) => `<option value="${id}">${label}</option>`)
                    .join("")}</select></label>
                  <label>템플릿 기본 제목 <input id="template-title" maxlength="160" required /></label>
                </div>
                <label>템플릿 본문 (Markdown) <textarea id="template-body" rows="10" maxlength="250000" spellcheck="false" required></textarea></label>
                <div class="actions">
                  <button id="template-save" type="submit" disabled>${demo ? "이 탭에 저장" : production ? "템플릿 검토 요청" : "공용 템플릿 저장"}</button>
                  <button id="template-reload" type="button">저장된 템플릿 다시 불러오기</button>
                </div>
                <div class="conflict" id="template-conflict" hidden>
                  <label>저장소의 최신 제목 <input id="template-latest-title" readonly /></label>
                  <label>저장소의 최신 본문 <textarea id="template-latest-body" rows="6" readonly></textarea></label>
                  <button id="template-rebase" type="button">비교한 편집본으로 계속</button>
                </div>
              </fieldset>
              <p id="template-status" role="status" aria-live="polite"></p>
              <a id="template-review" hidden>GitHub에서 검토 요청 열기</a>
            </form>
          </details>
          <form id="note-form">
            <fieldset id="editor-fields" aria-labelledby="editor-heading">
              <label>공개 범위 <select id="visibility"><option value="public">공개 · 발행</option><option value="private">${production ? "비공개 · 전용 저장소" : "비공개 · 이 브라우저에만 저장"}</option></select></label>
              <p id="visibility-help" class="muted" aria-live="polite"></p>
              <label>제목 <input id="title" required maxlength="160" /></label>
              <div class="fields">
                <label>카테고리
                  <select id="category">
                  </select>
                </label>
                <label>하위 카테고리
                  <input id="subcategory" list="subcategories" maxlength="100" placeholder="예: sensors/vision" />
                  <datalist id="subcategories"></datalist>
                </label>
                <label>URL 이름 (공개 시 사용)
                  <input id="slug" pattern="(?!(?:index)$)[a-z0-9]+(?:-[a-z0-9]+)*" maxlength="80" required placeholder="예: robot-control" />
                </label>
                <label>태그 <input id="tags" placeholder="robotics, 제어" /></label>
              </div>
              <p id="current-path" class="muted" hidden></p>
              <div class="actions"><button type="button" id="check-slug" hidden>URL 이름 확인</button><button type="button" id="apply-slug" hidden>추천 URL 이름 적용</button><span id="slug-status" class="muted" aria-live="polite"></span></div>
              <details id="metadata-panel">
                <summary>문서 메타데이터 및 템플릿</summary>
                <div class="fields compact-fields">
                  <label>요약 <input id="description" maxlength="160" /></label>
                  <label>문서 유형 <select id="document-type"><option value="">선택</option></select></label>
                  <label>문서 성숙도 <select id="document-status"><option value="">선택</option><option value="working">작업 중</option><option value="reviewed">검토됨</option><option value="maintained">관리 중</option></select></label>
                  <label>작성일 <input id="document-created" type="date" /></label>
                  <label>초판 공개일 <input id="document-published" type="date" /></label>
                  <label class="inline-control"><input id="document-listing" type="checkbox" />인덱스 문서</label>
                  <label>이전 공개 경로 <input id="document-aliases" placeholder="예: wiki/old-note" /></label>
                  <label>사용자 지정 순서 <input id="document-order" min="0" type="number" step="1" /></label>
                  <label>시리즈 <input id="document-series" maxlength="120" /></label>
                  <label>시리즈 순서 <input id="document-series-order" min="0" type="number" step="1" /></label>
                  <label>참고문헌 <textarea id="document-references" rows="4" placeholder="항목당 한 줄"></textarea></label>
                  <p id="document-information" class="muted"></p>
                  <button type="button" id="insert-template">선택한 유형의 템플릿 삽입</button>
                </div>
              </details>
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
                <button type="button" id="new-private" hidden>새 비공개 초안</button>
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
                <button type="button" id="private-publish-review" hidden disabled>공개 발행 검토</button>
                <button type="button" id="private-withdraw-review" hidden disabled>비공개 전환 검토</button>
                <button type="submit" id="commit" ${demo ? "disabled" : ""}>${production ? "운영 자동 발행" : "GitHub 저장 및 발행 요청"}</button>
                ${demo ? "" : `<span class="muted">${production ? "글과 이미지를 공개 GitHub에 저장합니다. 자동 검사에 통과한 글만 병합하고 발행합니다." : "저장하면 공개 개발 브랜치에 커밋하고 미리보기 발행을 요청합니다."}</span>`}
              </div>
            </fieldset>
          </form>
          <details id="document-structure" hidden>
            <summary>문서 이동 및 삭제</summary>
            <p class="muted">논리 분류를 이동하면 파일과 공개 주소가 유지됩니다.</p>
            <div class="actions">
              <label>이동할 분류 <select id="document-destination"></select></label>
              <button id="document-move" type="button">이동 검토</button>
              <button id="document-delete" type="button">삭제 검토</button>
            </div>
          </details>
          <section id="publication" aria-labelledby="publication-title" hidden>
            <h2 id="publication-title">발행 상태</h2>
            <p id="publish-status" aria-live="polite"></p>
            <p id="publish-sha" class="muted"></p>
            <div class="actions">
              <a id="review-link" hidden>GitHub 검토 요청</a>
              <a id="actions-link" hidden>GitHub Actions</a>
              <a id="deployment-link" hidden>Vercel 배포 확인</a>
              <a id="published-link" hidden>발행한 글 열기</a>
              <button type="button" id="open-published-edit" hidden>기존 글 이어서 수정</button>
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
