import { markdownInput } from "./markdown-input.js"

export function templateManagement(api, demo) {
  const field = (key) => document.getElementById("template-" + key)
  const form = field("form")
  const types = field("type")
  const title = field("title")
  const body = markdownInput(field("body"))
  const status = field("status")
  const save = field("save")
  const conflict = field("conflict")
  let catalog
  let selected = types.value
  let base
  let revision
  let comparison
  let busy = false

  const dirty = () => Boolean(base && (title.value !== base.title || body.read() !== base.body))

  function message(text, error = false) {
    status.textContent = text
    status.dataset.error = String(error)
  }

  function open(type) {
    selected = types.value = type
    base = catalog.researchTemplates[type]
    revision = catalog.templateRevision ?? null
    title.value = base.title
    body.reset(base.body)
    save.disabled = true
    conflict.hidden = true
    field("review").hidden = true
    message("")
  }

  function receive(record) {
    const keep = busy || dirty()
    catalog = record
    if (!keep) open(selected)
  }

  function canLeave() {
    return !busy && (!dirty() || confirm("저장하지 않은 템플릿 변경을 버릴까요?"))
  }

  types.addEventListener("change", () => {
    if (canLeave()) open(types.value)
    else types.value = selected
  })

  form.addEventListener("input", (event) => {
    if (event.target !== title && event.target !== field("body")) return
    save.disabled = !dirty() || !conflict.hidden
    field("review").hidden = true
    if (conflict.hidden) message(dirty() ? "저장하지 않은 템플릿 변경이 있습니다." : "")
  })

  function lock(value) {
    busy = field("fields").disabled = value
  }

  field("reload").addEventListener("click", async () => {
    if (!canLeave()) return
    lock(true)
    try {
      catalog = await api("registry")
      open(selected)
      message("저장된 템플릿을 불러왔습니다.")
    } catch (error) {
      message(error.message, true)
    } finally {
      lock(false)
    }
  })

  field("rebase").addEventListener("click", () => {
    base = comparison.researchTemplates[selected]
    revision = comparison.templateRevision ?? null
    conflict.hidden = true
    save.disabled = !dirty()
    message("최신 버전을 기준으로 편집합니다. 변경 내용을 확인한 뒤 저장하세요.")
  })

  async function showConflict() {
    comparison = catalog = await api("registry")
    const latest = catalog.researchTemplates[selected]
    field("latest-title").value = latest.title
    field("latest-body").value = latest.body
    conflict.hidden = false
    save.disabled = true
    message("다른 변경이 먼저 저장됐습니다. 내 편집본과 최신 템플릿을 비교하세요.", true)
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault()
    if (busy || !dirty() || !conflict.hidden) return
    const input = {
      type: selected,
      title: title.value,
      body: body.read(),
      expectedRevision: revision,
    }
    if (!input.title.trim() || !input.body.trim())
      return message("템플릿의 제목과 본문을 입력하세요.", true)
    if (
      !input.title.isWellFormed() ||
      /[\u0000-\u001f\u007f]/.test(input.title) ||
      input.title.length > 160
    )
      return message("기본 제목을 한 줄로 160자 이내로 입력하세요.", true)
    if (new TextEncoder().encode(input.body).length > 250000)
      return message("템플릿 본문은 250 KB까지 저장할 수 있습니다.", true)
    lock(true)
    try {
      const result = await api("template", { data: input })
      if (result.review) {
        open(selected)
        const link = field("review")
        link.href = "https://github.com/pachylab/blog/pull/" + result.review
        link.hidden = false
        message("운영 템플릿 검토 요청 #" + result.review + "을 만들었습니다. 병합 후 적용됩니다.")
      } else {
        catalog = result
        open(selected)
        message(
          demo
            ? "이 탭에 템플릿을 저장했습니다."
            : "공용 템플릿을 GitHub에 저장했습니다. 커밋 " + result.sha.slice(0, 12),
        )
      }
    } catch (error) {
      message(error.message, true)
      if (error.status === 409) {
        try {
          await showConflict()
        } catch {
          message(
            "최신 템플릿을 불러오지 못했습니다. 입력한 내용은 남아 있습니다. 잠시 후 다시 저장하세요.",
            true,
          )
        }
      }
    } finally {
      lock(false)
    }
  })

  return {
    receive,
    canLeave,
    unsaved: () => busy || dirty(),
    get: (type) => catalog?.researchTemplates[type],
    discard: () => {
      if (catalog) open(selected)
    },
  }
}
