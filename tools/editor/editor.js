const field = (id) => document.getElementById(id)
const status = field("status")
const form = field("note-form")
const commit = field("commit")
let revision = null
let working = false
let changed = false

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
  commit.disabled = working || !revision || changed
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
  return { category: field("category").value, slug: field("slug").value.trim() }
}

function note() {
  return {
    ...key(),
    title: field("title").value,
    tags: field("tags")
      .value.split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    markdown: field("markdown").value,
    revision,
  }
}

function populate(data) {
  form.reset()
  field("category").value = data?.category ?? "physical-ai"
  field("slug").value = data?.slug ?? ""
  field("title").value = data?.title ?? ""
  field("tags").value = data?.tags.join(", ") ?? ""
  field("markdown").value = data?.markdown ?? ""
  revision = data?.revision ?? null
  changed = false
  field("slug").readOnly = Boolean(revision)
  field("category").disabled = Boolean(revision)
  field("preview").srcdoc = ""
  setCommitState()
}

async function refreshNotes(selected = "") {
  const list = field("notes")
  const notes = await api("notes")
  list.replaceChildren(new Option("글 선택", ""))
  for (const entry of notes) {
    list.append(new Option(entry.title + " · " + entry.category, entry.category + "/" + entry.slug))
  }
  list.value = selected
}

async function changeSession(authorized) {
  field("login").hidden = authorized
  field("workspace").hidden = !authorized
  field("logout").hidden = !authorized
  if (authorized) await refreshNotes()
  else {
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
      const { category, slug } = key()
      field("notes").value = revision ? category + "/" + slug : ""
      return
    }
    const [category, slug] = event.target.value.split("/")
    populate(slug ? await api("note?" + new URLSearchParams({ category, slug })) : null)
    say("")
  }),
)

field("new-note").addEventListener("click", () => {
  if (working || (changed && !window.confirm("저장하지 않은 변경을 닫을까요?"))) return
  field("notes").value = ""
  populate(null)
  field("title").focus()
})

form.addEventListener("input", (event) => {
  if (event.target === field("image")) return
  changed = true
  setCommitState()
})

form.addEventListener("submit", (event) => {
  event.preventDefault()
  run(async () => {
    const data = await api("save", note())
    populate(data)
    await refreshNotes(data.category + "/" + data.slug)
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
