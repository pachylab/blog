const field = (id) => document.getElementById(id)
const form = field("note-form")
const draftKey = "pachylab-editor-draft-v1"
const publicationKey = "pachylab-editor-publication-v1"
const categoryNames = { "physical-ai": "Physical AI", journal: "Journal", wiki: "Wiki", "": "루트" }
const stage = {
  queued: "빌드 대기 중입니다.",
  building: "GitHub Actions에서 빌드하고 있습니다.",
  buildFailed: "빌드에 실패했습니다. 저장한 GitHub 커밋을 확인하세요.",
  deploying: "빌드가 끝났습니다. 미리보기 배포를 확인하고 있습니다.",
  deploymentFailed: "저장한 글의 미리보기 배포를 확인하지 못했습니다.",
  published: "미리보기에 발행했습니다.",
}
let notes = []
let working = false
let dirty = false
let currentPath = null
let revision = null
let images = []
let lastPublication = null
let timer

function say(message, error = false) {
  const status = field("status")
  status.textContent = message
  status.dataset.error = String(error)
}

async function api(action, options = {}) {
  const query = new URLSearchParams({ action, ...options.query })
  const response = await fetch(
    "/api/admin?" + query,
    options.data === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(options.data),
        },
  )
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error ?? "관리자 요청에 실패했습니다.")
  return result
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

function note() {
  return {
    path: currentPath,
    revision,
    category: field("category").value,
    slug: field("slug").value.trim(),
    title: field("title").value,
    tags: field("tags")
      .value.split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
    markdown: field("markdown").value,
    images,
  }
}

function populate(data) {
  form.reset()
  currentPath = data?.path ?? null
  revision = data?.revision ?? null
  images = data?.images ?? []
  field("title").value = data?.title ?? ""
  field("category").value = data?.category ?? "physical-ai"
  field("slug").value = data?.slug ?? ""
  field("tags").value = data?.tags?.join(", ") ?? ""
  field("markdown").value = data?.markdown ?? ""
  field("category").disabled = Boolean(currentPath) || images.length > 0
  field("slug").disabled = Boolean(currentPath)
  field("slug").readOnly = !currentPath && images.length > 0
  field("current-path").hidden = !currentPath
  field("current-path").textContent = currentPath ?? ""
  field("preview").srcdoc = ""
  dirty = false
}

function filterNotes() {
  const group = field("filter-category").value
  const query = field("query").value.trim().toLocaleLowerCase("ko")
  const select = field("notes")
  select.replaceChildren(new Option("글 선택", ""))
  for (const entry of notes) {
    if (
      (group === "all" || group === entry.category) &&
      (!query || (entry.title + " " + entry.path).toLocaleLowerCase("ko").includes(query))
    ) {
      select.append(new Option(entry.title + " · " + entry.path, entry.path))
    }
  }
  select.value = currentPath ?? ""
}

async function refreshNotes() {
  notes = await api("notes")
  const select = field("filter-category")
  const selected = select.value
  select.replaceChildren(new Option("전체", "all"))
  for (const category of [...new Set(notes.map((entry) => entry.category))].sort()) {
    select.append(new Option(categoryNames[category] ?? category, category))
  }
  if ([...select.options].some((option) => option.value === selected)) select.value = selected
  filterNotes()
}

function readSaved(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key))
  } catch {
    return null
  }
}

async function showSession() {
  const session = await api("session")
  field("login").hidden = session.authorized
  field("logout").hidden = !session.authorized
  field("workspace").hidden = !session.authorized
  field("github-login").hidden = !session.enabled
  field("notice").textContent = session.enabled
    ? "허용된 GitHub 관리자 계정으로 로그인하세요."
    : "GitHub App 인증 설정이 완료되면 글을 편집할 수 있습니다."
  const error = new URLSearchParams(location.search).get("error")
  if (error === "access") say("관리자 계정과 GitHub App 저장소 권한을 확인하세요.", true)
  if (error === "auth") say("GitHub 로그인을 완료할 수 없습니다. 다시 시도하세요.", true)
  if (session.authorized) {
    const draft = readSaved(draftKey)
    if (draft) {
      populate(draft)
      dirty = true
      say("이 탭에 임시 저장한 글을 복원했습니다.")
    }
    lastPublication = readSaved(publicationKey)
    if (lastPublication) void checkPublication()
    await refreshNotes()
  }
}

function saveDraft() {
  sessionStorage.setItem(draftKey, JSON.stringify(note()))
  dirty = false
  say("이 탭에 임시 저장했습니다. GitHub에 저장하려면 발행을 누르세요.")
}

async function preview() {
  const result = await api("preview", { data: note() })
  field("preview").srcdoc =
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/blog/static/katex/katex.min.css">' +
    result.html
  say("미리보기를 갱신했습니다.")
}

function messagePublication(text) {
  field("publication").hidden = false
  field("publish-status").textContent = text
  field("publish-sha").textContent = lastPublication?.sha ? "커밋 " + lastPublication.sha : ""
}

async function checkPublication() {
  if (!lastPublication) return
  clearTimeout(timer)
  const current = lastPublication
  messagePublication(stage.queued)
  try {
    const result = await api("status", { query: { sha: current.sha, path: current.path } })
    if (lastPublication !== current) return
    messagePublication(stage[result.state] ?? "상태를 확인하고 있습니다.")
    const workflow = field("actions-link")
    workflow.hidden = !result.actions
    if (result.actions) workflow.href = result.actions
    const published = field("published-link")
    published.hidden = !result.url
    if (result.url) published.href = result.url
    if (["queued", "building", "deploying"].includes(result.state)) {
      timer = setTimeout(checkPublication, 8_000)
    }
  } catch (error) {
    messagePublication("상태를 읽지 못했습니다. " + error.message)
  }
}

function confirmClose() {
  return !dirty || window.confirm("임시 저장하지 않은 편집 내용을 닫을까요?")
}

field("logout").addEventListener("click", () =>
  run(async () => {
    if (!confirmClose()) return
    await api("logout", { data: {} })
    field("publication").hidden = true
    clearTimeout(timer)
    lastPublication = null
    sessionStorage.removeItem(draftKey)
    sessionStorage.removeItem(publicationKey)
    populate(null)
    await showSession()
    say("로그아웃했습니다.")
  }),
)

field("filter-category").addEventListener("change", filterNotes)
field("query").addEventListener("input", filterNotes)
field("notes").addEventListener("change", (event) =>
  run(async () => {
    if (!confirmClose()) {
      filterNotes()
      return
    }
    const path = event.target.value
    populate(path ? await api("note", { query: { path } }) : null)
    say("")
  }),
)
field("new-note").addEventListener("click", () => {
  if (!working && confirmClose()) {
    populate(null)
    filterNotes()
    field("title").focus()
    say("")
  }
})
form.addEventListener("input", (event) => {
  if (event.target.id !== "image") dirty = true
})

field("image").addEventListener("change", () =>
  run(async () => {
    const input = field("image")
    const file = input.files[0]
    if (!file) return
    try {
      if (!currentPath && !/^(?!index$)[a-z0-9]+(-[a-z0-9]+)*$/.test(field("slug").value.trim())) {
        throw new Error("이미지를 첨부하기 전에 URL 이름을 입력하세요.")
      }
      if (file.size > 2_000_000) throw new Error("이미지는 각각 2 MB까지 첨부할 수 있습니다.")
      const bytes = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(",")[1])
        reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."))
        reader.readAsDataURL(file)
      })
      const asset = await api("attach", {
        data: {
          path: currentPath,
          category: field("category").value,
          slug: field("slug").value.trim(),
          bytes,
        },
      })
      if (!images.includes(bytes)) images.push(bytes)
      field("slug").readOnly = true
      field("category").disabled = true
      const markdown = field("markdown")
      markdown.setRangeText(
        "\n![첨부 이미지](" + asset.relative + ")\n",
        markdown.selectionStart,
        markdown.selectionEnd,
        "end",
      )
      dirty = true
      say("이미지를 추가했습니다. 미리보기에서 확인할 수 있습니다.")
    } finally {
      input.value = ""
    }
  }),
)

field("refresh-preview").addEventListener("click", () => run(preview))
field("draft").addEventListener("click", () => run(saveDraft))
field("check-publication").addEventListener("click", checkPublication)
form.addEventListener("submit", (event) => {
  event.preventDefault()
  run(async () => {
    say("GitHub에 저장하고 있습니다.")
    const result = await api("publish", { data: note() })
    currentPath = result.path
    revision = result.revision
    images = []
    dirty = false
    field("slug").disabled = true
    field("category").disabled = true
    field("current-path").textContent = currentPath
    field("current-path").hidden = false
    sessionStorage.removeItem(draftKey)
    lastPublication = { sha: result.sha, path: result.path }
    sessionStorage.setItem(publicationKey, JSON.stringify(lastPublication))
    field("actions-link").hidden = true
    field("published-link").hidden = true
    say(result.unchanged ? "GitHub에 같은 내용이 저장되어 있습니다." : "GitHub에 저장했습니다.")
    void checkPublication()
    await refreshNotes()
  })
})

showSession().catch(() => {
  field("notice").textContent = "관리자 서비스 상태를 확인할 수 없습니다."
})
