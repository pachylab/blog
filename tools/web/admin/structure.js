const field = (id) => document.getElementById(id)
const sorted = (rows) => [...rows].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
const option = (row) => new Option(row.name, row.id)

function summarize(plan) {
  if (plan.documents) {
    const heading =
      plan.action === "delete"
        ? "아래 글의 공개 주소가 사라집니다. 첨부 원본은 Git에 남습니다."
        : plan.documents.length + "개 글의 분류를 바꿉니다. 파일 위치와 공개 주소는 유지됩니다."
    return [
      heading,
      ...plan.documents.map(
        (item) =>
          item.route +
          (plan.action === "delete" ? "" : "\n  " + (item.before ?? "미분류") + " → " + item.after),
      ),
    ].join("\n")
  }
  if (plan.orderChanges) {
    return [
      "표시 순서 또는 상위 분류를 변경합니다.",
      ...plan.orderChanges.map(
        (item) => item.id + "  " + item.before.join(" / ") + " → " + item.after.join(" / "),
      ),
    ].join("\n")
  }
  const row = plan.after ?? plan.before
  return [
    plan.action === "remove" ? "비어 있는 구조 항목을 삭제합니다." : "콘텐츠 구조를 변경합니다.",
    row.name,
    row.path ?? row.root,
    row.urlPath ?? row.urlPrefix,
    ...(plan.before && plan.after && plan.before.name !== plan.after.name
      ? [plan.before.name + " → " + plan.after.name]
      : []),
  ].join("\n")
}

export function structureManagement(api, { changed, say }) {
  const form = field("structure-form")
  const kindField = field("structure-kind")
  const itemField = field("structure-item")
  let state
  let moving = null
  let busy = false

  const input = (key) => field("structure-" + key)
  const rows = () => state.registry[kindField.value === "source" ? "sources" : "categories"]
  const selected = () => rows().find((row) => row.id === itemField.value)

  function fillItem() {
    const source = kindField.value === "source"
    const row = selected()
    for (const [key, value] of Object.entries({
      id: row?.id ?? "",
      name: row?.name ?? "",
      description: row?.description ?? "",
      order: row?.order ?? 10,
      path: source ? (row?.root ?? "") : (row?.path ?? ""),
      url: source ? (row?.urlPrefix ?? "") : (row?.urlPath ?? ""),
      access: row?.access ?? "edit",
    })) {
      input(key).value = value
    }
    for (const key of ["id", "path", "url"]) input(key).readOnly = Boolean(row)
    for (const key of ["enabled", "nav", "publish"]) input(key).checked = row?.[key] ?? true
    for (const key of ["parent", "source", "nav"]) input(key + "-label").hidden = source
    for (const key of ["publish", "access"]) input(key + "-label").hidden = !source
    input("parent").replaceChildren(
      new Option("최상위", ""),
      ...sorted(state.registry.categories.filter((item) => item.id !== row?.id)).map(option),
    )
    input("parent").value = row?.parentId ?? ""
    input("source").replaceChildren(...sorted(state.registry.sources).map(option))
    if (row?.sourceId) input("source").value = row.sourceId
    input("source").disabled = Boolean(row)
    input("delete").disabled = !row
    input("up").disabled = !row
    input("down").disabled = !row
  }

  function fillItems(id = "") {
    itemField.replaceChildren(new Option("새 항목", ""), ...sorted(rows()).map(option))
    if (rows().some((row) => row.id === id)) itemField.value = id
    fillItem()
  }

  async function load() {
    state = await api("registry")
    fillItems(itemField.value)
    changed(state)
    field("structure-panel").hidden = false
    return state
  }

  function payload() {
    const base = {
      name: input("name").value.trim(),
      description: input("description").value.trim(),
      order: Number(input("order").value),
      enabled: input("enabled").checked,
    }
    return kindField.value === "source"
      ? {
          ...base,
          root: input("path").value.trim(),
          urlPrefix: input("url").value.trim(),
          access: input("access").value,
          publish: input("publish").checked,
        }
      : {
          ...base,
          sourceId: input("source").value,
          parentId: input("parent").value || null,
          path: input("path").value.trim(),
          urlPath: input("url").value.trim(),
          nav: input("nav").checked,
        }
  }

  async function apply(action, data) {
    if (!state || busy) return
    busy = true
    try {
      const input = { ...data, expectedRevision: state.revision, expectedHead: state.head }
      const { plan, confirmation } = await api(action, { data: { ...input, dryRun: true } })
      if (!confirm(summarize(plan) + "\n\nGitHub에 저장할까요?")) return
      const result = await api(action, { data: { ...input, confirmation } })
      await load()
      if (action === "registry" && data.kind === kindField.value) fillItems(data.id)
      say(
        result.review
          ? "운영 검토 요청 #" + result.review + "을 만들었습니다."
          : "콘텐츠 구조를 GitHub에 저장했습니다. 커밋 " + result.sha.slice(0, 12),
      )
      return result
    } catch (error) {
      say(error.message, true)
    } finally {
      busy = false
    }
  }

  function categoryDragHandlers(element, category) {
    function placement(event) {
      const rect = element.getBoundingClientRect()
      const fraction = (event.clientY - rect.top) / rect.height
      return fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "child"
    }
    element.draggable = true
    element.title = "가장자리에 놓아 순서를 바꾸거나 가운데에 놓아 하위 분류로 이동"
    element.addEventListener("dragstart", (event) => {
      moving = category.id
      event.dataTransfer.effectAllowed = "move"
      event.dataTransfer.setData("text/plain", category.id)
    })
    element.addEventListener("dragend", () => {
      moving = null
      delete element.dataset.drop
    })
    element.addEventListener("dragover", (event) => {
      if (!moving || moving === category.id) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      element.dataset.drop = placement(event)
    })
    element.addEventListener("dragleave", () => delete element.dataset.drop)
    element.addEventListener("drop", (event) => {
      if (!moving || moving === category.id) return
      event.preventDefault()
      const origin = state.registry.categories.find((row) => row.id === moving)
      const position = placement(event)
      moving = null
      delete element.dataset.drop
      if (!origin) return
      const operation =
        position === "child"
          ? {
              operation: "save",
              value: { ...origin, parentId: category.id },
            }
          : { operation: "place", siblingId: category.id, placement: position }
      void apply("registry", { ...operation, kind: "category", id: origin.id })
    })
  }

  const registryChange = (operation, options = {}) =>
    apply("registry", {
      operation,
      kind: kindField.value,
      id: input("id").value.trim(),
      ...options,
    })
  form.addEventListener("submit", (event) => {
    event.preventDefault()
    void registryChange("save", { value: payload() })
  })
  kindField.addEventListener("change", () => fillItems())
  itemField.addEventListener("change", fillItem)
  input("refresh").addEventListener(
    "click",
    () => void load().catch((error) => say(error.message, true)),
  )
  input("delete").addEventListener("click", () => void registryChange("remove"))
  input("up").addEventListener("click", () => void registryChange("shift", { direction: -1 }))
  input("down").addEventListener("click", () => void registryChange("shift", { direction: 1 }))
  return { load, apply, categoryDragHandlers }
}
