const field = (id) => document.getElementById(id)
const loginErrors = new Map([
  ["restart", "로그인 요청을 확인할 수 없습니다. 이 화면에서 GitHub 로그인을 다시 시작하세요."],
  ["code", "GitHub가 이 인증 코드를 거부했습니다. 이 화면에서 새 로그인을 시작하세요."],
  ["cancelled", "GitHub 로그인이 취소되었습니다. 이 화면에서 다시 로그인할 수 있습니다."],
  ["account", "이 GitHub 계정은 관리자 목록에 없습니다. 허용된 계정으로 다시 로그인하세요."],
  ["repository", "이 GitHub 계정에 pachylab/blog 저장소 편집 권한이 필요합니다."],
  [
    "installation",
    "pachylab 계정의 GitHub App 설치 설정에서 블로그 CMS 앱을 열고, Only select repositories에서 blog 하나를 선택해 저장하세요. 이미 선택했다면 앱의 저장소 권한을 확인하세요.",
  ],
  [
    "credentials",
    "GitHub가 앱 인증정보를 거부했습니다. 이 배포의 Vercel 환경변수에 같은 GitHub App의 Client ID와 유효한 Client Secret을 설정한 뒤 다시 배포하세요.",
  ],
  [
    "callback",
    "GitHub App의 Callback URL을 이 관리자 페이지 주소와 일치시키세요. 주소 끝은 /api/admin입니다.",
  ],
  ["email", "GitHub 계정 설정에서 기본 이메일 주소 인증을 마친 뒤 다시 로그인하세요."],
  ["upstream", "GitHub의 인증 응답을 확인할 수 없습니다. 잠시 후 이 화면에서 다시 로그인하세요."],
  ["exchange", "GitHub가 인증 코드 교환 요청을 거부했습니다. 이 화면에서 새 로그인을 시작하세요."],
  ["token", "GitHub App 설정에서 사용자 액세스 토큰 만료를 활성화하세요."],
  ["auth", "GitHub 로그인을 완료할 수 없습니다. 다시 시도하세요."],
])
const names = { "physical-ai": "Physical AI", journal: "Journal", wiki: "Wiki", "": "루트" }
const categoryName = (category) =>
  category
    .split("/")
    .map((part, index) => (index ? part : (names[part] ?? part)))
    .join(" / ")
const stage = {
  queued: "GitHub에 저장했습니다. 빌드 대기 중입니다.",
  building: "GitHub에 저장했습니다. Actions에서 검사와 빌드를 진행하고 있습니다.",
  buildFailed: "빌드에 실패했습니다. GitHub에 저장한 커밋과 Actions 로그를 확인하세요.",
  deploying: "빌드가 끝났습니다. 이 커밋의 미리보기 배포를 기다리고 있습니다.",
  unconfirmed:
    "GitHub에 저장했습니다. Actions 실행 기록에서 이 커밋의 브라우저 검사 결과를 확인하세요.",
  workflowFailed: "GitHub에 저장했습니다. GitHub Actions에서 실패한 단계를 확인하세요.",
  deploymentFailed:
    "미리보기 배포에 실패했습니다. Actions 로그를 확인하고 실패한 작업을 다시 실행하세요.",
  credentialsRequired:
    "GitHub에 저장했습니다. 자동 배포에 필요한 Actions Vercel 토큰 설정을 기다리고 있습니다.",
  manualPublished:
    "이 커밋의 미리보기 공개를 확인했습니다. Actions 자동 배포는 완료되지 않았습니다.",
  review: "운영 발행 검토 요청을 열었습니다. GitHub의 검사 결과를 확인하고 검토 후 병합하세요.",
  reviewClosed: "운영 발행 검토가 병합 없이 닫혔습니다. GitHub에서 요청을 다시 열 수 있습니다.",
  verificationFailed: "원격 브라우저 검사에 실패했습니다. Actions와 배포 기록을 확인하세요.",
  superseded: "브랜치에 더 최신 커밋이 있습니다. 현재 사이트의 발행 버전을 확인하세요.",
  published: "미리보기에 발행했습니다.",
}
const failureHelp = {
  dependencies: "의존성 설치에 실패했습니다. Actions에서 패키지 설치 로그를 확인하세요.",
  types: "TypeScript 타입 검사에 실패했습니다. Actions 로그에 표시된 파일과 줄을 확인하세요.",
  markdownFormat:
    "게시글 Markdown 형식 검사에 실패했습니다. Actions에서 해당 경로를 확인하고 글을 다시 저장하세요.",
  repositoryFormat:
    "저장소 파일 형식 검사에 실패했습니다. Actions에서 Prettier가 표시한 파일을 확인하세요.",
  typesOrFormat:
    "이전 워크플로의 타입·형식 통합 검사에 실패했습니다. Actions 로그에서 실패한 검사와 파일을 확인하세요.",
  tests: "자동 테스트에 실패했습니다. Actions에서 실패한 테스트를 확인하세요.",
  pagesBuild: "GitHub Pages 후보의 Quartz 빌드에 실패했습니다. Actions에서 빌드 로그를 확인하세요.",
  previewBuild: "미리보기의 Quartz 빌드에 실패했습니다. Actions에서 빌드 로그를 확인하세요.",
  vercel: "Vercel 미리보기 배포에 실패했습니다. Actions에서 배포 단계를 확인하세요.",
  browser:
    "배포 후 원격 브라우저 검사에 실패했습니다. Actions에서 브라우저 검사 결과를 확인하세요.",
  interrupted:
    "Actions 작업이 완료되지 않았습니다. 실행 기록에서 취소 또는 중단 사유를 확인하세요.",
  unknown: "Actions 실행에 실패했습니다. 실행 기록에서 실패한 단계를 확인하세요.",
}
const productionStage = {
  queued: "운영 커밋이 병합됐습니다. Pages 검사를 기다리고 있습니다.",
  deploying: "GitHub Pages에서 이 운영 커밋을 확인하고 있습니다.",
  deploymentFailed:
    "운영 Pages 배포에 실패했습니다. Actions에서 실패한 작업을 다시 실행할 수 있습니다.",
  published: "운영 블로그에 발행했습니다.",
}
const finalStages = new Set([
  "published",
  "manualPublished",
  "credentialsRequired",
  "buildFailed",
  "workflowFailed",
  "unconfirmed",
  "deploymentFailed",
  "reviewClosed",
  "verificationFailed",
  "superseded",
])
const deploymentsUrl = "https://vercel.com/pachylab/pachylab-blog-preview/deployments"
const slugPattern = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/
const categories = ["physical-ai", "journal", "wiki"]
const folderPath = (path) => path.split("/").slice(1, -1).join("/")
const keyboard = {
  heading: (text) => "## " + (text || "제목"),
  list: (text) =>
    (text || "항목")
      .split("\n")
      .map((line) => "- " + line)
      .join("\n"),
  table: () => "| 항목 | 값 |\n| --- | --- |\n| 이름 | 값 |",
  link: (text) => "[" + (text || "링크 텍스트") + "](https://example.com)",
  code: (text) => "\n```" + field("code-language").value + "\n" + text + "\n```\n",
  math: (text) => "\n$$\n" + (text || "E = mc^2") + "\n$$\n",
  mermaid: (text) => "\n```mermaid\n" + (text || "flowchart LR\n  A[입력] --> B[출력]") + "\n```\n",
}

function storageRead(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key))
  } catch {
    return null
  }
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(",")[1])
    reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."))
    reader.readAsDataURL(file)
  })
}

export function startEditor(api, { demo = false } = {}) {
  const prefix = demo ? "pachylab-demo-v2:" : "pachylab-editor-v2:"
  const draftKey = (path) => prefix + "draft:" + (path ?? "new")
  const activeKey = prefix + "active"
  const publicationKey = prefix + "publication"
  const form = field("note-form")
  const markdown = field("markdown")
  const frame = field("preview")
  const initialOptions = [...field("category").options]
  let categoriesByPath = []
  let notes = []
  let currentPath = null
  let revision = null
  let images = []
  let working = false
  let dirty = false
  let draftTimer
  let pendingDraft = false
  let previewTimer
  let previewRequest
  let frameReady = false
  let previewHtml = ""
  let searchTimer
  let searchRequest
  let latest
  let lastPublication
  let production = false
  let publicationTimer

  function say(message, error = false) {
    const output = field("status")
    output.textContent = message
    output.dataset.error = String(error)
  }

  function payload() {
    return {
      path: currentPath,
      revision,
      category: field("category").value,
      subcategory: field("subcategory").value.trim(),
      slug: field("slug").value.trim(),
      title: field("title").value,
      tags: field("tags")
        .value.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      markdown: markdown.value,
      images: images.map((item) => item.bytes),
    }
  }

  function updatePath() {
    const location = field("current-path")
    const { category, subcategory, slug } = payload()
    const path =
      currentPath ??
      (slugPattern.test(slug) &&
        ["content", category, subcategory, slug + ".md"].filter(Boolean).join("/"))
    location.hidden = !path
    location.textContent = path || ""
  }

  function populate(data) {
    clearTimeout(draftTimer)
    form.reset()
    currentPath = data?.path ?? null
    revision = data?.revision ?? null
    images = data?.attachments ?? (data?.images ?? []).map((bytes) => ({ bytes }))
    field("title").value = data?.title ?? ""
    const group = currentPath ? folderPath(currentPath).split("/") : []
    const root = group[0] ?? data?.category ?? "physical-ai"
    const category = field("category")
    category.replaceChildren(...initialOptions)
    if (!categories.includes(root)) category.append(new Option(names[root] ?? root, root))
    category.value = root
    field("subcategory").value = currentPath ? group.slice(1).join("/") : (data?.subcategory ?? "")
    field("slug").value = data?.slug ?? currentPath?.split("/").at(-1).slice(0, -3) ?? ""
    field("tags").value = data?.tags?.join(", ") ?? ""
    markdown.value = data?.markdown ?? ""
    const locked = Boolean(currentPath) || images.length > 0
    category.disabled = locked
    field("subcategory").readOnly = locked
    field("slug").readOnly = locked
    field("editor-heading").textContent = currentPath ? "글 수정" : "새 글 작성"
    field("discard-draft").hidden = !data?.localDraft
    field("remove-images").hidden = images.length === 0
    field("draft-status").textContent = data?.localDraft ? "이 탭의 임시 글을 복원했습니다." : ""
    latest = undefined
    field("conflict").hidden = true
    field("latest-panel").hidden = true
    field("resolve-conflict").hidden = true
    dirty = Boolean(data?.localDraft)
    pendingDraft = false
    updatePath()
    updateSubcategories()
    renderNotes()
    schedulePreview(0)
  }

  function persistDraft() {
    if (!dirty) return true
    try {
      sessionStorage.setItem(
        draftKey(currentPath),
        JSON.stringify({ ...payload(), images: undefined, attachments: images }),
      )
      sessionStorage.setItem(activeKey, JSON.stringify(currentPath ?? "new"))
      pendingDraft = false
      field("draft-status").textContent = "이 탭에 임시 저장했습니다."
      field("discard-draft").hidden = false
      return true
    } catch {
      field("draft-status").textContent =
        "임시 저장에 실패했습니다. 작성한 내용을 다운로드할 수 있습니다."
      return false
    }
  }

  function markChanged() {
    dirty = true
    pendingDraft = true
    updatePath()
    clearTimeout(draftTimer)
    draftTimer = setTimeout(persistDraft, 450)
    schedulePreview()
  }

  function canLeave() {
    if (!dirty) return true
    if (!persistDraft()) {
      say("다른 글을 열기 전에 이 임시 글을 다운로드하세요.", true)
      return false
    }
    return confirm("지금 편집 중인 글은 이 탭에 임시 저장했습니다. 다른 화면으로 이동할까요?")
  }

  function openDraft(path) {
    const saved = storageRead(draftKey(path))
    if (!saved) return false
    populate({ ...saved, localDraft: true })
    return true
  }

  function updateSubcategories() {
    const base = field("category").value + "/"
    field("subcategories").replaceChildren(
      ...categoriesByPath
        .filter((value) => value.startsWith(base))
        .map((value) => new Option(value.slice(base.length))),
    )
  }

  function renderNotes() {
    const filter = field("filter-category").value
    const list = field("notes")
    list.replaceChildren()
    const matches = notes.filter(
      (entry) =>
        filter === "all" || entry.category === filter || entry.category.startsWith(filter + "/"),
    )
    for (const entry of matches) {
      const item = document.createElement("li")
      const button = document.createElement("button")
      const title = document.createElement("strong")
      const context = document.createElement("span")
      button.type = "button"
      button.dataset.path = entry.path
      if (entry.path === currentPath) button.setAttribute("aria-current", "true")
      title.textContent = entry.title
      context.textContent = [categoryName(entry.category), entry.modified]
        .filter(Boolean)
        .join(" · ")
      button.append(title, context)
      item.append(button)
      list.append(item)
    }
    field("list-status").textContent = matches.length
      ? matches.length + "개 · 최근 수정순"
      : "표시할 글이 없습니다."
  }

  async function refreshNotes(query = field("query").value.trim()) {
    searchRequest?.abort()
    const controller = new AbortController()
    searchRequest = controller
    try {
      const results = await api("notes", { query: { q: query }, signal: controller.signal })
      if (controller.signal.aborted) return
      notes = results
      if (!query) {
        const paths = new Set(categories)
        for (const entry of notes) {
          const parts = entry.category.split("/")
          for (let count = 1; count <= parts.length; count++) {
            paths.add(parts.slice(0, count).join("/"))
          }
        }
        categoriesByPath = [...paths].sort()
        const dropdown = field("filter-category")
        const selected = dropdown.value
        dropdown.replaceChildren(
          new Option("전체", "all"),
          ...categoriesByPath.map((category) => new Option(categoryName(category), category)),
        )
        if (paths.has(selected)) dropdown.value = selected
        updateSubcategories()
      }
      renderNotes()
    } catch (error) {
      if (!controller.signal.aborted) field("list-status").textContent = error.message
    }
  }

  function displayPreview() {
    if (frameReady) frame.contentWindow.postMessage({ type: "preview", html: previewHtml }, "*")
  }

  async function requestPreview() {
    previewRequest?.abort()
    const controller = new AbortController()
    previewRequest = controller
    try {
      const result = await api("preview", { data: payload(), signal: controller.signal })
      if (controller.signal.aborted) return
      previewHtml = result.html
      field("preview-status").textContent = ""
      displayPreview()
    } catch (error) {
      if (!controller.signal.aborted) field("preview-status").textContent = error.message
    }
  }

  function schedulePreview(delay = 350) {
    previewRequest?.abort()
    clearTimeout(previewTimer)
    previewTimer = setTimeout(requestPreview, delay)
  }

  function setView(view) {
    field("panes").dataset.view = view
    for (const button of document.querySelectorAll("[data-view]")) {
      if (button.tagName === "BUTTON")
        button.setAttribute("aria-pressed", String(button.dataset.view === view))
    }
    if (view !== "edit") schedulePreview(0)
  }

  async function run(action) {
    if (working) return
    working = true
    field("editor-fields").disabled = true
    try {
      await action()
    } catch (error) {
      say(error.message, true)
    } finally {
      field("editor-fields").disabled = false
      working = false
    }
  }

  function replaceSelection(text) {
    markdown.setRangeText(text, markdown.selectionStart, markdown.selectionEnd, "end")
    markdown.focus()
    markChanged()
  }

  async function addImages(files) {
    if (!files.length || working) return
    await run(async () => {
      try {
        for (const file of files) {
          if (file.size > 2_000_000) throw new Error("2 MB 이하 이미지를 첨부하세요.")
          const bytes = await readImage(file)
          const list = images.some((image) => image.bytes === bytes)
            ? images
            : [...images, { bytes, size: file.size }]
          const size = list.reduce(
            (sum, image) => sum + (image.size ?? Math.floor((image.bytes.length * 3) / 4)),
            0,
          )
          if (list.length > 12 || size > 2_900_000)
            throw new Error("최대 12개, 합계 2.9 MB까지 첨부할 수 있습니다.")
          const { path, category, subcategory, slug } = payload()
          const asset = await api("attach", { data: { path, category, subcategory, slug, bytes } })
          images = list
          const found = images.find((image) => image.bytes === bytes)
          found.relative = asset.relative
          field("category").disabled = true
          field("subcategory").readOnly = true
          field("slug").readOnly = true
          field("remove-images").hidden = false
          replaceSelection("\n![첨부 이미지](" + asset.relative + ")\n")
        }
        say("이미지를 추가했습니다.")
      } finally {
        field("image").value = ""
      }
    })
    markdown.focus()
  }

  async function checkPublication(polls = 0) {
    clearTimeout(publicationTimer)
    const item = lastPublication
    if (!item) return
    field("publication").hidden = false
    field("publish-sha").textContent = "GitHub 커밋 " + item.sha
    try {
      const info = await api("status", { query: item })
      if (item !== lastPublication) return
      field("publish-sha").textContent = info.deployedSha
        ? "운영 커밋 " + info.deployedSha
        : "GitHub 커밋 " + item.sha
      const failure =
        Object.hasOwn(failureHelp, info.failureStage) && failureHelp[info.failureStage]
      field("publish-status").textContent =
        ((failure && "GitHub에 저장했습니다. " + failure) ||
          (production && productionStage[info.state]) ||
          stage[info.state] ||
          "발행 상태를 확인하는 중입니다.") +
        (polls >= 30 && !finalStages.has(info.state)
          ? " 상태 새로고침으로 다시 확인할 수 있습니다."
          : "")
      for (const [id, url] of [
        ["review-link", info.review],
        ["actions-link", info.actions],
        [
          "deployment-link",
          !production &&
          ["deploying", "deploymentFailed", "verificationFailed"].includes(info.state)
            ? deploymentsUrl
            : null,
        ],
        ["published-link", info.url],
      ]) {
        field(id).hidden = !url
        if (url) field(id).href = url
      }
      if (!finalStages.has(info.state) && polls < 30) {
        publicationTimer = setTimeout(() => checkPublication(polls + 1), 6000)
      }
    } catch (error) {
      if (item === lastPublication) {
        field("publish-status").textContent =
          "GitHub에 저장한 커밋의 발행 상태를 조회하지 못했습니다. " + error.message
      }
    }
  }

  async function submit() {
    if (
      production &&
      !confirm("이 글과 첨부는 공개 GitHub의 검토 요청에 올라갑니다. 운영 발행 검토를 요청할까요?")
    )
      return
    persistDraft()
    say("GitHub에 저장하고 있습니다.")
    const previousPath = currentPath
    const data = payload()
    let result
    try {
      result = await api("publish", { data })
    } catch (error) {
      if (error.status === 409) {
        latest = undefined
        field("latest-panel").hidden = true
        field("resolve-conflict").hidden = true
        field("conflict").hidden = false
      }
      throw error
    }
    lastPublication = { sha: result.sha, path: result.path }
    if (result.review) {
      lastPublication.review = result.review
      lastPublication.reviewRef = result.reviewRef
      dirty = false
      say("운영 발행 검토를 요청했습니다.")
    } else {
      populate({ ...data, path: result.path, revision: result.revision, images: [] })
      try {
        sessionStorage.removeItem(draftKey(previousPath))
        sessionStorage.removeItem(activeKey)
      } catch {
        // Saved in GitHub even if browser storage is unavailable.
      }
      say(result.unchanged ? "GitHub에 같은 내용이 저장되어 있습니다." : "GitHub에 저장했습니다.")
    }
    try {
      sessionStorage.setItem(publicationKey, JSON.stringify(lastPublication))
    } catch {
      // The current tab can still show the publication status.
    }
    for (const id of ["review-link", "actions-link", "deployment-link", "published-link"])
      field(id).hidden = true
    void checkPublication()
    await refreshNotes()
  }

  async function init() {
    if (!demo) {
      const session = await api("session")
      production = session.mode === "production"
      field("github-login").hidden = !session.enabled
      field("notice").textContent = session.enabled
        ? "허용된 GitHub 관리자 계정으로 로그인하세요."
        : "GitHub App 인증 설정이 완료되면 글을 편집할 수 있습니다."
      field("login").hidden = session.authorized
      field("logout").hidden = !session.authorized
      const reason = new URLSearchParams(location.search).get("login_error")
      const loginError = loginErrors.get(reason)
      field("installation-settings").hidden = session.authorized || reason !== "installation"
      if (loginError) say(loginError, true)
      if (!session.authorized) return
      lastPublication = storageRead(publicationKey) ?? storageRead("pachylab-editor-publication-v1")
    }
    field("workspace").hidden = false
    setView(matchMedia("(max-width: 760px)").matches ? "edit" : "split")
    const active = storageRead(activeKey)
    if (!active || !openDraft(active === "new" ? null : active)) {
      const old = !demo && storageRead("pachylab-editor-draft-v1")
      if (old) {
        populate({ ...old, localDraft: true })
        if (persistDraft()) sessionStorage.removeItem("pachylab-editor-draft-v1")
      } else {
        populate(demo ? await api("sample") : undefined)
      }
    }
    if (lastPublication) void checkPublication()
    await refreshNotes()
  }

  window.addEventListener("message", (event) => {
    if (
      event.source === frame.contentWindow &&
      event.origin === "null" &&
      event.data?.type === "preview-ready"
    ) {
      frameReady = true
      displayPreview()
    }
  })
  const connectFrame = () => frame.contentWindow?.postMessage({ type: "preview-connect" }, "*")
  frame.addEventListener("load", connectFrame)
  connectFrame()
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return
    if (pendingDraft) persistDraft()
    event.preventDefault()
    event.returnValue = true
  })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && pendingDraft) persistDraft()
  })

  field("query").addEventListener("input", () => {
    clearTimeout(searchTimer)
    searchRequest?.abort()
    searchTimer = setTimeout(refreshNotes, 320)
  })
  field("filter-category").addEventListener("change", renderNotes)
  field("category").addEventListener("change", updateSubcategories)
  field("new-note").addEventListener("click", () => {
    if (working) return
    if (currentPath) {
      if (!canLeave()) return
      if (!openDraft(null)) populate()
    }
    field("title").focus()
  })
  field("notes").addEventListener("click", (event) => {
    const path = event.target.closest("button[data-path]")?.dataset.path
    if (!path || path === currentPath) return
    void run(async () => {
      if (!canLeave()) return
      if (!openDraft(path)) populate(await api("note", { query: { path } }))
      say("")
    })
  })
  field("logout").addEventListener("click", () =>
    run(async () => {
      if (!canLeave()) return
      await api("logout", { data: {} })
      dirty = false
      location.replace("/api/admin")
    }),
  )
  for (const input of form.querySelectorAll(
    "#title, #category, #subcategory, #slug, #tags, #markdown",
  )) {
    input.addEventListener("input", markChanged)
  }
  for (const button of document.querySelectorAll("button[data-view]")) {
    button.addEventListener("click", () => setView(button.dataset.view))
  }
  for (const button of document.querySelectorAll("[data-insert]")) {
    button.addEventListener("click", () => {
      const selection = markdown.value.slice(markdown.selectionStart, markdown.selectionEnd)
      replaceSelection(keyboard[button.dataset.insert](selection))
    })
  }
  field("image").addEventListener("change", (event) => void addImages([...event.target.files]))
  markdown.addEventListener("dragover", (event) => {
    if (event.dataTransfer.types.includes("Files")) event.preventDefault()
  })
  markdown.addEventListener("drop", (event) => {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    void addImages([...event.dataTransfer.files])
  })
  markdown.addEventListener("paste", (event) => {
    const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"))
    if (!files.length) return
    event.preventDefault()
    void addImages(files)
  })
  field("remove-images").addEventListener("click", () => {
    if (!confirm("아직 저장하지 않은 첨부 이미지를 제거할까요?")) return
    for (const { relative } of images) {
      if (relative)
        markdown.value = markdown.value.replaceAll("![첨부 이미지](" + relative + ")", "")
    }
    images = []
    field("category").disabled = Boolean(currentPath)
    field("slug").readOnly = Boolean(currentPath)
    field("subcategory").readOnly = Boolean(currentPath)
    field("remove-images").hidden = true
    markChanged()
  })
  field("draft").addEventListener("click", () => {
    if (!dirty) field("draft-status").textContent = "임시 저장할 변경이 없습니다."
    else persistDraft()
  })
  field("export-draft").addEventListener("click", () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" }),
    )
    const link = document.createElement("a")
    link.download = (field("slug").value || "pachylab") + "-draft.json"
    link.href = url
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  field("discard-draft").addEventListener("click", () =>
    run(async () => {
      if (!confirm("이 탭의 임시 글을 삭제할까요?")) return
      const original = currentPath ? await api("note", { query: { path: currentPath } }) : undefined
      sessionStorage.removeItem(draftKey(currentPath))
      sessionStorage.removeItem(activeKey)
      populate(original)
    }),
  )
  field("review-conflict").addEventListener("click", () =>
    run(async () => {
      const path = currentPath ?? field("current-path").textContent
      latest = await api("note", { query: { path } })
      field("latest-markdown").value = latest.markdown
      field("latest-panel").hidden = false
      field("resolve-conflict").hidden = !currentPath
      if (!currentPath) say("이미 사용 중인 URL 이름입니다. 새 글에 다른 이름을 사용하세요.", true)
    }),
  )
  field("resolve-conflict").addEventListener("click", () => {
    if (!latest || !confirm("최신 GitHub 내용을 검토하고 필요한 변경을 편집기에 합쳤습니까?"))
      return
    revision = latest.revision
    latest = undefined
    field("conflict").hidden = true
    markChanged()
    persistDraft()
    say("저장 기준을 최신 버전으로 변경했습니다. 검토 후 다시 저장하세요.")
  })
  field("check-publication").addEventListener("click", () => void checkPublication())
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    if (!demo) void run(submit)
  })

  init().catch((error) => {
    if (field("workspace").hidden)
      field("notice").textContent = "관리자 서비스 상태를 확인할 수 없습니다."
    else say(error.message, true)
  })
}
