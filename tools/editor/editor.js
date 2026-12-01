const field = (id) => document.getElementById(id)
const status = field("status")
const form = field("note-form")
const commit = field("commit")
let revision = null
let working = false
let changed = false
let structure
let selectedPath
let selectedCategory
let loadedMarkdown = ""
let writable = true

function say(message, error = false) {
  status.textContent = message
  status.dataset.error = String(error)
}

async function api(endpoint, data) {
  const response = await fetch(
    "/api/" + endpoint,
    data === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  )
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? "요청에 실패했습니다.")
  return result
}

function setCommitState() {
  commit.disabled = working || !revision || changed || !writable
}

async function run(action) {
  if (working) return
  working = true
  setCommitState()
  try {
    await action()
  } catch (error) {
    say(error.message, true)
  } finally {
    working = false
    setCommitState()
  }
}

function key() {
  return selectedPath
    ? {
        path: selectedPath,
        categoryId:
          field("category").value && field("category").value !== selectedCategory
            ? field("category").value
            : undefined,
      }
    : { category: field("category").value, slug: field("slug").value.trim() }
}

const metadataFields = {
  type: "type",
  status: "review-status",
  description: "description",
  created: "created",
  published: "published",
  aliases: "aliases",
  references: "references",
  series: "series",
  order: "order",
  seriesOrder: "seriesOrder",
  draft: "draft",
  listing: "listing",
}

function metadata() {
  const patch = {}
  for (const [name, id] of Object.entries(metadataFields)) {
    let value = field(id).value.trim()
    if (!value) value = null
    else if (name === "aliases" || name === "references")
      value = value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    else if (name === "order" || name === "seriesOrder") value = Number(value)
    else if (name === "draft" || name === "listing") value = value === "true"
    patch[name] = value
  }
  return patch
}

function categories(current) {
  const { registry } = structure
  const byId = new Map(registry.categories.map((category) => [category.id, category]))
  const label = (category) => {
    const names = [category.name]
    for (let parent = byId.get(category.parentId); parent; parent = byId.get(parent.parentId))
      names.unshift(parent.name)
    return names.join(" / ")
  }
  const choices = registry.categories
    .filter((item) => item.id === current || structure.writableCategories.includes(item.id))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "ko"))
  field("category").replaceChildren(...choices.map((item) => new Option(label(item), item.id)))
  if (selectedPath && !current) {
    field("category").prepend(new Option("분류 없음", ""))
    field("category").value = ""
  } else if (current) field("category").value = current
}

function showNewDestination() {
  if (selectedPath || !structure) return
  const category = structure.registry.categories.find((item) => item.id === field("category").value)
  const source = structure.registry.sources.find((item) => item.id === category?.sourceId)
  field("location").hidden = !source
  if (source)
    field("location").textContent = [
      source.name,
      category.path,
      "/blog/" + category.urlPath + "/",
    ].join(" · ")
}

function note() {
  const edited = field("markdown").value
  // A textarea normalizes CRLF even when only the title or metadata changes.
  const markdown = edited === loadedMarkdown.replace(/\r\n?/g, "\n") ? loadedMarkdown : edited
  return {
    ...key(),
    metadata: metadata(),
    title: field("title").value,
    tags: field("tags")
      .value.split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    markdown,
    revision,
  }
}

function populate(data) {
  form.reset()
  selectedPath = data?.path
  selectedCategory = data?.category
  writable = data?.writable ?? true
  if (structure) categories(data?.category)
  for (const [name, id] of Object.entries(metadataFields)) {
    const value = data?.metadata?.[name]
    field(id).value = Array.isArray(value) ? value.join("\n") : (value ?? "")
  }
  if (!data && structure?.templates["technical-note"]) field("type").value = "technical-note"
  field("location").hidden = !data
  field("location").textContent = data
    ? [data.sourceId, data.path, data.url, !writable && "읽기 전용"].filter(Boolean).join(" · ")
    : ""
  for (const input of form.querySelectorAll("input, select, textarea, button"))
    input.disabled = !writable && input.id !== "refresh-preview"
  field("slug").value = data?.slug ?? ""
  field("title").value = data?.title ?? ""
  field("tags").value = data?.tags.join(", ") ?? ""
  loadedMarkdown = data?.markdown ?? ""
  field("markdown").value = loadedMarkdown
  revision = data?.revision ?? null
  changed = false
  field("slug").readOnly = Boolean(revision)
  field("category").disabled = !writable
  field("preview").srcdoc = ""
  showNewDestination()
  setCommitState()
}

async function refreshNotes(selected = "") {
  const list = field("notes")
  const notes = await api("notes")
  list.replaceChildren(new Option("글 선택", ""))
  for (const entry of notes) {
    list.append(new Option(entry.title + " · " + entry.path, entry.path))
  }
  list.value = selected
}

async function changeSession(authorized) {
  field("login").hidden = authorized
  field("workspace").hidden = !authorized
  field("logout").hidden = !authorized
  if (authorized) {
    structure = await api("structure")
    field("type").replaceChildren(
      new Option("미지정", ""),
      ...Object.entries(structure.templates).map(([key, value]) => new Option(value.title, key)),
    )
    populate(null)
    await refreshNotes()
  } else {
    populate(null)
    field("notes").replaceChildren()
  }
}

async function renderPreview() {
  const result = await api("preview", note())
  field("preview").srcdoc = result.html
  say("미리보기를 갱신했습니다.")
}

field("login-form").addEventListener("submit", (event) => {
  event.preventDefault()
  run(async () => {
    try {
      const result = await api("login", { password: field("password").value })
      await changeSession(result.authorized)
      say("")
    } finally {
      field("password").value = ""
    }
  })
})

field("logout").addEventListener("click", () =>
  run(async () => {
    await api("logout", {})
    await changeSession(false)
    say("로그아웃했습니다.")
  }),
)

field("notes").addEventListener("change", (event) =>
  run(async () => {
    if (changed && !window.confirm("저장하지 않은 변경을 닫을까요?")) {
      field("notes").value = selectedPath ?? ""
      return
    }
    const path = event.target.value
    populate(path ? await api("note?" + new URLSearchParams({ path })) : null)
    say("")
  }),
)

field("apply-template").addEventListener("click", () => {
  const template = structure.templates[field("type").value]
  if (!template) return say("먼저 문서 유형을 선택하세요.", true)
  if (field("markdown").value && !window.confirm("기존 본문을 유형별 서식으로 바꿀까요?")) return
  field("markdown").value = template.body
  changed = true
  setCommitState()
})

field("new-note").addEventListener("click", () => {
  if (working || (changed && !window.confirm("저장하지 않은 변경을 닫을까요?"))) return
  field("notes").value = ""
  populate(null)
  field("title").focus()
})

form.addEventListener("input", (event) => {
  if (event.target === field("image")) return
  if (event.target === field("category")) showNewDestination()
  changed = true
  setCommitState()
})

form.addEventListener("submit", (event) => {
  event.preventDefault()
  run(async () => {
    const data = await api("save", note())
    populate(data)
    await refreshNotes(data.path)
    say("로컬에 저장했습니다.")
  })
})

field("image").addEventListener("change", () =>
  run(async () => {
    const input = field("image")
    const file = input.files[0]
    if (!file) return
    try {
      if (!field("slug").reportValidity()) return
      if (file.size > 5 * 1024 * 1024) throw new Error("이미지는 5 MiB까지 첨부할 수 있습니다.")
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(",")[1])
        reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."))
        reader.readAsDataURL(file)
      })
      const result = await api("upload", { ...key(), bytes: data })
      const markdown = field("markdown")
      markdown.setRangeText(
        "\n" + result.markdown + "\n",
        markdown.selectionStart,
        markdown.selectionEnd,
        "end",
      )
      changed = true
      field("slug").readOnly = true
      field("category").disabled = true
      say("이미지를 첨부했습니다.")
    } finally {
      input.value = ""
    }
  }),
)

field("refresh-preview").addEventListener("click", () =>
  run(async () => {
    if (field("slug").reportValidity()) await renderPreview()
  }),
)

commit.addEventListener("click", () =>
  run(async () => {
    say("Quartz를 빌드하고 있습니다.")
    const result = await api("commit", { ...key(), revision })
    say("개발 브랜치에 커밋했습니다. " + result.sha.slice(0, 12))
  }),
)

api("session")
  .then((result) => changeSession(result.authorized))
  .catch((error) => say(error.message, true))
