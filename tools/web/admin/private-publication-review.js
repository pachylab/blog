const imageTypes = { png: "png", jpg: "jpeg", gif: "gif", webp: "webp" }
const invalid = () => new Error("공개 검토용 첨부파일이 저장된 비공개 원본과 일치하지 않습니다.")

async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

// Verify the exact local image bytes against the server's signed publication plan.
// The review never loads remote images or interprets private Markdown as HTML.
export async function reviewImages(plan, attachments) {
  if (!Array.isArray(plan.assets) || !Array.isArray(attachments)) throw invalid()
  if (plan.assets.length !== attachments.length || plan.assets.length > 12) throw invalid()
  const byPath = new Map(attachments.map((asset) => [asset.relative, asset]))
  const seen = new Set()
  const result = []
  for (const asset of plan.assets) {
    const name = asset.path?.split("/").at(-1)
    const match = /^([a-f0-9]{32})\.(png|jpg|gif|webp)$/.exec(name ?? "")
    if (!match || seen.has(name)) throw invalid()
    const local = byPath.get("./media/" + name)
    if (
      !local ||
      typeof local.bytes !== "string" ||
      local.bytes.length > 2_800_000 ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      asset.size > 2_000_000 ||
      !/^[a-f0-9]{64}$/.test(asset.sha256) ||
      !asset.sha256.startsWith(match[1])
    )
      throw invalid()
    const bytes = Uint8Array.from(atob(local.bytes), (char) => char.charCodeAt(0))
    if (bytes.length !== asset.size || (await digest(bytes)) !== asset.sha256) throw invalid()
    seen.add(name)
    result.push({
      path: asset.path,
      size: asset.size,
      sha256: asset.sha256,
      src: "data:image/" + imageTypes[match[2]] + ";base64," + local.bytes,
    })
  }
  return result
}

export async function reviewPrivatePublication(plan, attachments) {
  if (
    typeof plan.markdown !== "string" ||
    typeof plan.route !== "string" ||
    !Array.isArray(plan.aliases) ||
    !Number.isSafeInteger(plan.expiresAt) ||
    Date.now() >= plan.expiresAt
  )
    throw new Error("공개 발행 계획이 만료되었거나 올바르지 않습니다. 다시 검토하세요.")

  const images = await reviewImages(plan, attachments)
  const dialog = document.createElement("dialog")
  dialog.className = "private-publication-review"
  dialog.setAttribute("aria-labelledby", "private-publication-title")
  const element = (tag, text, parent = dialog) => {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    parent.append(node)
    return node
  }
  const heading = element("h2", "비공개 글 공개 발행 검토")
  heading.id = "private-publication-title"
  element(
    "p",
    "승인하면 아래 원문과 첨부파일이 공개 GitHub에 기록됩니다. 병합 전에도 열람될 수 있으며 공개 Git 이력은 남을 수 있습니다. 비공개 원본은 삭제하지 않습니다.",
  )
  element("p", "공개 주소: " + plan.route)
  element("p", "저장 경로: " + plan.path)
  element("p", "별칭: " + (plan.aliases.join(", ") || "없음"))
  element("p", "공개 기준 커밋: " + plan.base)
  const label = element("label", "공개 저장소에 기록할 최종 Markdown (메타데이터 포함)")
  const raw = element("textarea", undefined, label)
  raw.value = plan.markdown
  raw.readOnly = true
  raw.spellcheck = false
  raw.rows = 12
  element("h3", "공개 첨부파일 (" + images.length + "개)")
  const list = element("ul")
  list.className = "private-publication-assets"
  for (const asset of images) {
    const item = element("li", undefined, list)
    element("p", asset.path, item)
    const img = element("img", undefined, item)
    img.alt = "공개할 첨부 이미지"
    img.src = asset.src
    element("p", asset.size + " bytes · SHA-256 " + asset.sha256, item)
  }
  const consent = element("label")
  consent.className = "private-publication-consent"
  const check = element("input", undefined, consent)
  check.type = "checkbox"
  consent.append("위 원문과 첨부파일을 공개 GitHub에 기록하는 데 동의합니다.")
  const status = element("p", "승인 유효기간: " + new Date(plan.expiresAt).toLocaleTimeString())
  status.setAttribute("role", "status")
  const actions = element("div")
  actions.className = "actions"
  const cancel = element("button", "취소", actions)
  cancel.type = "button"
  const approve = element("button", "공개 발행 승인", actions)
  approve.type = "button"
  approve.disabled = true
  let accepted = false
  const expired = () => Date.now() >= plan.expiresAt
  function update() {
    approve.disabled = !check.checked || expired()
    if (expired()) status.textContent = "승인이 만료되었습니다. 취소하고 다시 검토하세요."
  }
  check.addEventListener("change", update)
  cancel.addEventListener("click", () => dialog.close())
  approve.addEventListener("click", () => {
    update()
    if (approve.disabled) return
    accepted = true
    dialog.close()
  })
  document.body.append(dialog)
  return new Promise((resolve, reject) => {
    const timer = setInterval(update, 1000)
    dialog.addEventListener(
      "close",
      () => {
        clearInterval(timer)
        dialog.remove()
        resolve(accepted && !expired())
      },
      { once: true },
    )
    try {
      dialog.showModal()
      cancel.focus()
      update()
    } catch (error) {
      clearInterval(timer)
      dialog.remove()
      reject(error)
    }
  })
}
