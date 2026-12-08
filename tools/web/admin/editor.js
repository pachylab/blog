import { markdownInput } from "./markdown-input.js"
import { templateManagement } from "./templates.js"
import { structureManagement } from "./structure.js"
import { reconcileReview } from "./publication-edit.js"
import { reviewPrivatePublication } from "./private-publication-review.js"
import {
  deletePrivate,
  listPrivate,
  localImage,
  privatePreview,
  privateRecord,
  rebaseAttachments,
  savePrivate,
} from "./private-drafts.js"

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
  review: "글을 GitHub에 저장했습니다. 자동 병합이 예약되지 않아 검토 요청을 확인해야 합니다.",
  autoMergePending: "자동 검증 중입니다. 검사를 통과하면 자동 병합 및 배포됩니다.",
  reviewCheckFailed: "발행 전 검사에 실패했습니다. 글은 GitHub에 보존되며 병합되지 않았습니다.",
  reviewBehind: "운영 브랜치에 새 변경이 있습니다. 기존 요청과 최신 글을 확인하세요.",
  reviewClosed: "운영 발행 검토가 병합 없이 닫혔습니다. GitHub에서 요청을 다시 열 수 있습니다.",
  verificationFailed: "원격 브라우저 검사에 실패했습니다. Actions와 배포 기록을 확인하세요.",
  superseded: "브랜치에 더 최신 커밋이 있습니다. 현재 사이트의 발행 버전을 확인하세요.",
  published: "미리보기에 발행했습니다.",
}
const failureHelp = {
  dependencies: "의존성 설치에 실패했습니다. Actions에서 패키지 설치 로그를 확인하세요.",
  types: "TypeScript 타입 검사에 실패했습니다. Actions 로그에 표시된 파일과 줄을 확인하세요.",
  contentValidation:
    "콘텐츠 검증에 실패했습니다. Actions에서 표시한 경로와 오류를 확인하고 해당 문서 또는 콘텐츠 레지스트리를 수정하세요.",
  markdownFormat:
    "이전 워크플로의 게시글 Markdown 서식 검사에 실패했습니다. 이 커밋의 Actions 기록에서 파일 경로를 확인하세요.",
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
  queued: "운영 커밋이 병합됐습니다. 자동 배포를 기다리고 있습니다.",
  deploying: "Vercel에서 이 운영 커밋을 배포하고 있습니다.",
  deploymentFailed: "운영 배포에 실패했습니다. Actions에서 실패한 작업을 다시 실행할 수 있습니다.",
  published: "운영 블로그에 발행했습니다.",
  unpublished: "공식 블로그와 Pages에서 글이 내려간 것을 확인했습니다.",
}
const finalStages = new Set([
  "published",
  "unpublished",
  "manualPublished",
  "credentialsRequired",
  "buildFailed",
  "workflowFailed",
  "unconfirmed",
  "deploymentFailed",
  "reviewClosed",
  "reviewCheckFailed",
  "reviewBehind",
  "verificationFailed",
  "superseded",
])
const deploymentsUrl = "https://vercel.com/pachylab/pachylab-blog-preview/deployments"
const slugPattern = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/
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
  let structure
  let openedNote
  let initialMetadata = {}
  const body = markdownInput(markdown)
  const selectedNotes = new Map()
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
  let pendingReview = null
  let mergedReceipt = null
  let recoveryPath = null
  let production = false
  let privateReady = false
  let privateId = null
  let privateRevision = null
  let suggestedSlug = null
  let publicationTimer
  const isPrivate = () => field("visibility").value === "private"
  const privateDraft = () => production && (isPrivate() || Boolean(privateId))
  const independent = () => production && isPrivate() && !currentPath
  const conversionBlocked = () =>
    production && ((isPrivate() && Boolean(currentPath)) || (!isPrivate() && Boolean(privateId)))
  const lockLocation = () =>
    Boolean(currentPath || pendingReview) || (images.length > 0 && !independent())
  const publicSlugPattern = field("slug").getAttribute("pattern")
  const compactWorkspace = matchMedia("(max-width: 55rem)")
  const manager = demo ? null : structureManagement(api, { changed: loadStructure, say })
  const templates = templateManagement(api, demo)
  const registryCategories = () => structure?.registry.categories ?? []
  const categoryById = (id) => registryCategories().find((item) => item.id === id)
  const categoryName = (id) => categoryById(id)?.name ?? id?.replaceAll("/", " / ") ?? "루트"
  const sourceById = (id) => structure?.registry.sources.find((item) => item.id === id)
  const editableCategories = () =>
    registryCategories().filter((item) => {
      if (sourceById(item.sourceId)?.access !== "edit") return false
      for (let current = item; current; current = categoryById(current.parentId)) {
        const source = sourceById(current.sourceId)
        if (!current.enabled || !source?.enabled || !source.publish) return false
      }
      return true
    })

  function showPanel(panel) {
    const workspace = field("workspace")
    workspace.dataset.panel = panel
    const libraryOpen = panel === "library"
    const toggle = field("toggle-library")
    toggle.setAttribute("aria-expanded", String(libraryOpen))
    toggle.textContent = libraryOpen ? "글 목록 숨기기" : "글 목록 열기"
    for (const name of ["library", "writing"])
      field("show-" + name).setAttribute("aria-pressed", String(name === panel))
    if (compactWorkspace.matches && workspace.getBoundingClientRect().top < 0)
      workspace.scrollIntoView({ block: "start" })
  }

  function say(message, error = false) {
    const output = field("status")
    output.textContent = message
    output.dataset.error = String(error)
  }

  function payload() {
    const metadata = {}
    for (const [key, id] of [
      ["description", "description"],
      ["type", "document-type"],
      ["status", "document-status"],
      ["created", "document-created"],
      ["published", "document-published"],
      ["series", "document-series"],
    ]) {
      const value = field(id).value
      if (value || initialMetadata[key]) metadata[key] = value
    }
    const listing = field("document-listing").checked
    if (listing || Object.hasOwn(initialMetadata, "listing")) metadata.listing = listing
    const aliases = field("document-aliases")
      .value.split(",")
      .map((value) => value.trim())
      .filter(Boolean)
    if (aliases.length || Object.hasOwn(initialMetadata, "aliases")) metadata.aliases = aliases
    for (const [key, id] of [
      ["order", "document-order"],
      ["seriesOrder", "document-series-order"],
    ]) {
      const value = field(id).value
      if (value || Object.hasOwn(initialMetadata, key)) metadata[key] = value ? Number(value) : null
    }
    const references = field("document-references")
      .value.split("\n")
      .map((value) => value.trim())
      .filter(Boolean)
    if (references.length || Object.hasOwn(initialMetadata, "references"))
      metadata.references = references
    return {
      path: currentPath,
      visibility: isPrivate() ? "private" : "public",
      restorePrivate: Boolean(privateId && currentPath && !isPrivate()),
      revision,
      category: field("category").value,
      subcategory: field("subcategory").value.trim(),
      slug: field("slug").value.trim(),
      title: field("title").value,
      tags: field("tags")
        .value.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      markdown: body.read(),
      images: images.map((item) => item.bytes),
      metadata,
    }
  }

  function updatePath() {
    const location = field("current-path")
    const { category, subcategory, slug } = payload()
    const selected = categoryById(category)
    const path =
      currentPath ??
      (selected &&
        slugPattern.test(slug) &&
        [selected.path, subcategory, slug + ".md"].filter(Boolean).join("/"))
    location.hidden = !path
    location.textContent = path || ""
  }

  function updatePrivatePublicationButton() {
    const button = field("private-publish-review")
    if (!button) return
    button.hidden = demo || !production || !isPrivate() || !privateId || !privateRevision
    button.disabled = !privateReady || dirty || Boolean(currentPath || pendingReview)
    button.title = dirty ? "수정한 내용을 먼저 비공개 저장하세요." : ""
    const withdraw = field("private-withdraw-review")
    if (!withdraw) return
    withdraw.hidden =
      demo ||
      !production ||
      isPrivate() ||
      !currentPath ||
      !revision ||
      openedNote?.editable === false ||
      currentPath.endsWith("/index.md") ||
      currentPath === "content/about.md"
    withdraw.disabled = !privateReady || dirty || Boolean(pendingReview)
    withdraw.title = dirty ? "저장하지 않은 공개 글의 변경 사항을 먼저 정리하세요." : ""
  }

  function visibilityChanged() {
    const local = isPrivate()
    const blocked = conversionBlocked()
    field("visibility-help").textContent = blocked
      ? "공개 범위를 직접 변경하지 말고 별도의 전환 검토 버튼을 사용하세요."
      : local
        ? production
          ? privateReady
            ? "비공개 전용 저장소에 저장합니다. URL은 발행 후보일 뿐이며 중복을 허용합니다."
            : "비공개 저장소에 별도로 로그인하세요. 공개 저장소에는 저장하지 않습니다."
          : "개발 환경에서는 이 브라우저에만 저장합니다."
        : "공개 발행하면 본문과 첨부가 공개 GitHub에 기록됩니다. 기존 URL은 유지합니다."
    field("commit").textContent = local
      ? "비공개 저장"
      : production
        ? "운영 자동 발행"
        : "GitHub 저장 및 발행 요청"
    field("commit").disabled =
      demo || openedNote?.editable === false || blocked || (production && local && !privateReady)
    field("visibility").disabled =
      production && Boolean(currentPath || privateId || pendingReview || images.length)
    const slug = field("slug")
    slug.required = !independent()
    if (independent()) slug.removeAttribute("pattern")
    else if (publicSlugPattern) slug.setAttribute("pattern", publicSlugPattern)
    const category = field("category")
    if (independent() && ![...category.options].some((option) => option.value === "")) {
      category.prepend(new Option("발행 후보 미정", ""))
    }
    category.disabled = lockLocation()
    field("subcategory").readOnly = lockLocation()
    slug.readOnly = lockLocation()
    field("check-slug").hidden = demo || local || Boolean(currentPath || pendingReview)
    field("new-private").hidden = demo
    field("apply-slug").hidden = true
    field("slug-status").textContent = ""
    suggestedSlug = null
    updatePrivatePublicationButton()
  }

  async function privateAuthorization() {
    privateReady = false
    const login = field("private-login")
    login.hidden = true
    try {
      const result = await fetch("/api/private-auth?action=session", {
        credentials: "same-origin",
        cache: "no-store",
      })
      if (!result.ok) {
        field("private-status").textContent = "비공개 인증 설정 또는 접근권한을 확인하세요."
        // A revoked private session is cleared by the endpoint. A new login can recover it.
        login.hidden = false
        return false
      }
      const session = await result.json()
      privateReady = session.enabled === true && session.authorized === true
      login.hidden = !session.enabled || privateReady
      if (!privateReady) field("private-status").textContent = "비공개 저장소 인증이 필요합니다."
      return privateReady
    } catch {
      field("private-status").textContent = "비공개 인증 상태를 확인하지 못했습니다."
      return false
    } finally {
      visibilityChanged()
    }
  }

  async function refreshPrivate() {
    if (demo) return
    const list = field("private-notes")
    list.replaceChildren()
    if (production && !(await privateAuthorization())) return
    try {
      const records = production ? await api("private-list") : await listPrivate()
      for (const record of records.sort((a, b) => b.updated - a.updated)) {
        const li = document.createElement("li")
        const open = document.createElement("button")
        open.type = "button"
        open.textContent = record.data.title || "(제목 없음)"
        open.addEventListener("click", () => {
          if (working || !canLeave()) return
          void run(async () => {
            const data = production
              ? await api("private-note", { query: { id: record.id } })
              : record.data
            populate(data)
            showPanel("writing")
          })
        })
        const remove = document.createElement("button")
        remove.type = "button"
        remove.textContent = "삭제"
        remove.addEventListener(
          "click",
          () =>
            void run(async () => {
              if (!confirm("선택한 미발행 글을 삭제할까요? Git 이력은 남을 수 있습니다.")) return
              if (production) {
                await api("private-delete", {
                  data: { privateId: record.id, privateRevision: record.revision },
                })
              } else await deletePrivate(record.id)
              if (privateId === record.id) {
                sessionStorage.removeItem(draftKey("private:" + privateId))
                sessionStorage.removeItem(activeKey)
                populate()
              }
              await refreshPrivate()
            }),
        )
        li.append(open, remove)
        list.append(li)
      }
      field("private-status").textContent = records.length + "개 저장됨"
    } catch {
      list.replaceChildren()
      if (production) {
        privateReady = false
        field("private-login").hidden = false
        visibilityChanged()
      }
      field("private-status").textContent = "비공개 목록을 불러오지 못했습니다."
    }
  }

  async function persistPrivate() {
    if (!isPrivate()) throw new Error("비공개 범위를 선택하세요.")
    const oldKey = draftKey(privateId ? "private:" + privateId : currentPath)
    if (pendingReview) {
      say("기존 발행 요청의 상태를 먼저 확인하세요.", true)
      return
    }
    if (production && currentPath)
      throw new Error("공개 글의 비공개 전환은 아직 사용할 수 없습니다.")
    if (production && !privateReady) throw new Error("비공개 저장소에 먼저 로그인하세요.")
    privateId ??= crypto.randomUUID()
    dirty = true
    persistDraft()
    if (production) {
      const result = await api("private-save", {
        data: { ...payload(), privateId, privateRevision },
      })
      privateRevision = result.revision
      visibilityChanged()
    } else await savePrivate(privateRecord(payload(), images, privateId))
    dirty = false
    pendingDraft = false
    clearTimeout(draftTimer)
    try {
      sessionStorage.removeItem(oldKey)
      sessionStorage.removeItem(draftKey("private:" + privateId))
      sessionStorage.removeItem(activeKey)
    } catch {
      // The explicit draft save already succeeded.
    }
    updatePrivatePublicationButton()
    field("discard-draft").hidden = true
    field("draft-status").textContent = production
      ? "비공개 전용 저장소에 저장했습니다."
      : "이 브라우저에 저장했습니다."
    say(production ? "미발행 저장 완료. 운영 블로그는 변경하지 않았습니다." : "비공개 저장 완료.")
    await refreshPrivate()
  }

  async function checkSlug() {
    if (currentPath || demo || isPrivate()) return true
    const { category, subcategory, slug } = payload()
    if (!slugPattern.test(slug)) throw new Error("영문 소문자 URL 이름을 입력하세요.")
    const result = await api("slug", { query: { category, subcategory, slug } })
    suggestedSlug = result.available ? null : result.slug
    field("apply-slug").hidden = result.available
    field("slug-status").textContent = result.available
      ? "사용 가능한 URL 이름입니다."
      : "이미 사용 중인 URL 이름입니다. 추천: " + result.slug
    return result.available
  }

  function populate(data) {
    clearTimeout(draftTimer)
    form.reset()
    openedNote = data
    pendingReview = data?.pendingReview ?? null
    recoveryPath = null
    if (pendingReview) lastPublication = pendingReview
    privateId = data?.privateId ?? null
    privateRevision = data?.privateRevision ?? null
    field("visibility").value =
      production && privateId
        ? "private"
        : (data?.visibility ?? (production && !data?.path ? "private" : "public"))
    currentPath = data?.path ?? null
    revision = data?.revision ?? null
    images = data?.attachments ?? (data?.images ?? []).map((bytes) => ({ bytes }))
    field("title").value = data?.title ?? ""
    const root =
      data?.categoryId ??
      (currentPath
        ? [...registryCategories()]
            .sort((a, b) => b.path.length - a.path.length)
            .find((item) => currentPath.startsWith(item.path + "/"))?.id
        : data?.category)
    const category = field("category")
    category.replaceChildren(...editableCategories().map((item) => new Option(item.name, item.id)))
    if (independent()) {
      category.prepend(new Option("발행 후보 미정", ""))
      category.value = ""
    }
    if (root) {
      if (!editableCategories().some((item) => item.id === root))
        category.append(new Option(categoryName(root), root))
      category.value = root
    }
    const categoryPath = categoryById(root)?.path?.slice("content/".length)
    const folder = currentPath && folderPath(currentPath)
    field("subcategory").value =
      folder && categoryPath && folder.startsWith(categoryPath + "/")
        ? folder.slice(categoryPath.length + 1)
        : (data?.subcategory ?? "")
    field("slug").value = data?.slug ?? currentPath?.split("/").at(-1).slice(0, -3) ?? ""
    field("tags").value = data?.tags?.join(", ") ?? ""
    initialMetadata = data?.metadata ?? {}
    field("description").value = initialMetadata.description ?? ""
    field("document-type").value =
      initialMetadata.type ??
      (currentPath
        ? ""
        : structure?.documentTypes.includes("technical-note")
          ? "technical-note"
          : "")
    field("document-status").value = initialMetadata.status ?? ""
    field("document-created").value = initialMetadata.created ?? ""
    field("document-published").value = initialMetadata.published ?? ""
    field("document-listing").checked = initialMetadata.listing === true
    field("document-aliases").value = Array.isArray(initialMetadata.aliases)
      ? initialMetadata.aliases.join(", ")
      : ""
    field("document-order").value = initialMetadata.order ?? ""
    field("document-series").value = initialMetadata.series ?? ""
    field("document-series-order").value = initialMetadata.seriesOrder ?? ""
    field("document-references").value = Array.isArray(initialMetadata.references)
      ? initialMetadata.references.join("\n")
      : ""
    field("document-information").textContent = [
      data?.sourceId && sourceById(data.sourceId)?.name,
      data?.route,
      data?.contentId,
      initialMetadata.created,
      initialMetadata.modified,
    ]
      .filter(Boolean)
      .join(" · ")
    body.reset(data?.markdown ?? "")
    const locked = lockLocation()
    category.disabled = locked
    field("subcategory").readOnly = locked
    field("slug").readOnly = locked
    field("editor-heading").textContent = pendingReview
      ? "발행 요청한 글"
      : currentPath
        ? "글 수정"
        : "새 글 작성"
    field("discard-draft").hidden = !data?.localDraft
    field("remove-images").hidden = images.length === 0
    field("document-structure").hidden =
      !manager ||
      !currentPath ||
      data?.editable === false ||
      currentPath.endsWith("/index.md") ||
      currentPath === "content/about.md"
    field("document-destination").replaceChildren(
      ...editableCategories().map((item) => new Option(item.name, item.id)),
    )
    if (root) field("document-destination").value = root
    visibilityChanged()
    field("draft-status").textContent = data?.localDraft ? "이 탭의 임시 글을 복원했습니다." : ""
    latest = undefined
    field("conflict").hidden = true
    field("latest-panel").hidden = true
    field("resolve-conflict").hidden = true
    dirty = Boolean(data?.localDraft)
    updatePrivatePublicationButton()
    pendingDraft = false
    updatePath()
    updateSubcategories()
    renderNotes()
    schedulePreview(0)
  }

  function persistDraft(force = false) {
    if (!dirty && !force) return true
    try {
      sessionStorage.setItem(
        draftKey(privateId ? "private:" + privateId : currentPath),
        JSON.stringify({
          ...payload(),
          privateId,
          privateRevision,
          pendingReview,
          images: undefined,
          attachments: images,
        }),
      )
      sessionStorage.setItem(
        activeKey,
        JSON.stringify(privateId ? "private:" + privateId : (currentPath ?? "new")),
      )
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
    body.read()
    dirty = true
    updatePrivatePublicationButton()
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
    if (pendingReview) void checkPublication()
    return true
  }

  function updateSubcategories() {
    const selected = categoryById(field("category").value)
    const base = selected?.path?.slice("content/".length) + "/"
    field("subcategories").replaceChildren(
      ...categoriesByPath
        .filter((value) => value.startsWith(base))
        .map((value) => new Option(value.slice(base.length))),
    )
  }

  function loadStructure(record) {
    structure = record
    templates.receive(record)
    const replaceOptions = (id, rows, placeholder) => {
      const select = field(id)
      const value = select.value
      select.replaceChildren(
        ...(!placeholder ? [] : [new Option(placeholder, id === "filter-category" ? "all" : "")]),
        ...rows.map(({ name, id }) => new Option(name, id)),
      )
      if ([...select.options].some((option) => option.value === value)) select.value = value
    }
    const typeOptions = [...field("template-type").options].map(({ value, text }) => ({
      id: value,
      name: text,
    }))
    if (independent()) {
      const value = field("category").value
      const rows = editableCategories()
      if (value && !rows.some((item) => item.id === value)) {
        rows.push({ id: value, name: categoryName(value) })
      }
      replaceOptions("category", rows, "발행 후보 미정")
    } else replaceOptions("category", editableCategories())
    replaceOptions("document-destination", editableCategories())
    replaceOptions("bulk-destination", editableCategories())
    replaceOptions("filter-category", registryCategories(), "전체 카테고리")
    replaceOptions("filter-source", record.registry.sources, "전체")
    replaceOptions("filter-type", typeOptions, "전체")
    replaceOptions("document-type", typeOptions, "선택")
    updateSubcategories()
    renderNotes()
  }

  function inCategory(entry, id) {
    const selected = categoryById(id)
    if (!selected) return false
    let current = categoryById(entry.categoryId)
    while (current) {
      if (current.id === id) return true
      current = categoryById(current.parentId)
    }
    if (entry.categoryId) return false
    return entry.path?.startsWith(selected.path + "/")
  }

  function renderCategoryTree() {
    const tree = field("category-tree")
    const expanded = new Map(
      [...tree.querySelectorAll("[data-category-children]")].map((element) => [
        element.dataset.categoryChildren,
        element.open,
      ]),
    )
    function children(parentId) {
      return registryCategories()
        .filter((item) => item.parentId === parentId)
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
        .map((item) => {
          const li = document.createElement("li")
          const button = document.createElement("button")
          button.type = "button"
          button.textContent =
            item.name + " (" + notes.filter((entry) => inCategory(entry, item.id)).length + ")"
          button.setAttribute("aria-pressed", String(field("filter-category").value === item.id))
          button.addEventListener("click", () => {
            field("filter-category").value = item.id
            renderNotes()
          })
          manager?.categoryDragHandlers(button, item)
          const nested = children(item.id)
          li.append(button)
          if (nested.length) {
            const details = document.createElement("details")
            const summary = document.createElement("summary")
            const list = document.createElement("ul")
            details.dataset.categoryChildren = item.id
            details.open = expanded.get(item.id) ?? false
            summary.textContent = "하위 분류"
            list.append(...nested)
            details.append(summary, list)
            li.append(details)
          }
          return li
        })
    }
    tree.replaceChildren(...children(null))
  }

  function renderNotes() {
    const filter = field("filter-category").value
    const source = field("filter-source").value
    const type = field("filter-type").value
    const tag = field("filter-tag").value.trim().toLocaleLowerCase("ko")
    const order = field("note-order").value
    const list = field("notes")
    list.replaceChildren()
    const matches = notes.filter(
      (entry) =>
        (filter === "all" || inCategory(entry, filter)) &&
        (!source || entry.sourceId === source) &&
        (!type || entry.type === type) &&
        (!tag || entry.tags?.some((value) => value.toLocaleLowerCase("ko") === tag)),
    )
    if (order === "title") matches.sort((a, b) => a.title.localeCompare(b.title, "ko"))
    else if (order === "order")
      matches.sort(
        (a, b) =>
          (a.order ?? Infinity) - (b.order ?? Infinity) || a.title.localeCompare(b.title, "ko"),
      )
    else if (order === "category")
      matches.sort(
        (a, b) =>
          (categoryById(a.categoryId)?.order ?? Infinity) -
            (categoryById(b.categoryId)?.order ?? Infinity) || a.title.localeCompare(b.title, "ko"),
      )
    else matches.sort((a, b) => String(b[order] ?? "").localeCompare(String(a[order] ?? "")))
    for (const entry of matches) {
      const item = document.createElement("li")
      const button = document.createElement("button")
      const title = document.createElement("strong")
      const context = document.createElement("span")
      context.className = "note-meta"
      button.type = "button"
      button.dataset.path = entry.path
      if (entry.path === currentPath) button.setAttribute("aria-current", "true")
      title.textContent = entry.title
      const category = document.createElement("span")
      if (entry.route === "/blog/" || entry.path === "content/index.md") {
        category.textContent = "블로그 홈"
      } else if (entry.path.endsWith("/index.md")) {
        const parent = categoryById(categoryById(entry.categoryId)?.parentId)
        category.textContent = parent ? parent.name + " · 분류 홈" : "분류 홈"
      } else {
        category.textContent =
          entry.categoryLabel || (entry.category ? categoryName(entry.category) : "최상위 페이지")
      }
      context.append(category)
      if (entry.type || entry.status) {
        const metadata = document.createElement("span")
        metadata.textContent = [entry.type, entry.status].filter(Boolean).join(" · ")
        context.append(metadata)
      }
      if (entry.modified) {
        const date = document.createElement("time")
        date.dateTime = entry.modified
        date.textContent = entry.modified
        date.title = "최근 수정 " + entry.modified
        context.append(date)
      }
      button.title = entry.path
      button.append(title, context)
      item.append(button)
      if (
        manager &&
        entry.editable &&
        entry.revision &&
        !entry.path.endsWith("/index.md") &&
        entry.path !== "content/about.md"
      ) {
        item.classList.add("with-selection")
        const select = document.createElement("input")
        select.type = "checkbox"
        select.checked = selectedNotes.has(entry.path)
        select.setAttribute("aria-label", entry.title + " 선택")
        select.addEventListener("change", () => {
          if (select.checked && selectedNotes.size >= 25) {
            select.checked = false
            say("한 번에 최대 25개 글을 선택할 수 있습니다.", true)
            return
          }
          if (select.checked) selectedNotes.set(entry.path, entry.revision)
          else selectedNotes.delete(entry.path)
          updateBulkControls()
        })
        const hitArea = document.createElement("label")
        hitArea.className = "note-select"
        hitArea.append(select)
        item.append(hitArea)
      }
      list.append(item)
    }
    field("list-order").textContent = matches.length
      ? (field("note-order").selectedOptions[0]?.textContent ?? "")
      : ""
    field("list-status").textContent = matches.length
      ? matches.length + "개"
      : "표시할 글이 없습니다."
    renderCategoryTree()
    updateBulkControls()
  }

  function updateBulkControls() {
    field("bulk-controls").hidden = !manager || !selectedNotes.size
    field("selected-notes").textContent = selectedNotes.size + "개 선택됨"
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
        const paths = new Set(
          registryCategories().map((item) => item.path.slice("content/".length)),
        )
        for (const entry of notes) {
          const parts = entry.category.split("/")
          for (let count = 1; count <= parts.length; count++) {
            paths.add(parts.slice(0, count).join("/"))
          }
        }
        categoriesByPath = [...paths].sort()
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
      if (isPrivate() || privateDraft()) {
        previewHtml = privatePreview(body.read())
        field("preview-status").textContent = "비공개 원문 표시 · 서버 전송 없음"
        displayPreview()
        return
      }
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
          const asset = isPrivate()
            ? await localImage(bytes, path?.split("/").at(-1).slice(0, -3) ?? slug, independent())
            : await api("attach", { data: { path, category, subcategory, slug, bytes } })
          images = list
          const found = images.find((image) => image.bytes === bytes)
          found.relative = asset.relative
          visibilityChanged()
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

  function draftLocation() {
    return privateId ? "private:" + privateId : currentPath
  }

  function migrateDraft(data) {
    const previous = draftLocation()
    populate(data)
    if (persistDraft(true) && previous !== draftLocation()) {
      try {
        sessionStorage.removeItem(draftKey(previous))
      } catch {
        // Keep the older recovery copy if storage is unavailable.
      }
    }
  }

  function settlePublication(item, info) {
    if (["private-publish", "withdraw"].includes(item.intent)) return
    const next = reconcileReview(
      {
        ...payload(),
        attachments: images,
        privateId,
        privateRevision,
        localDraft: dirty,
      },
      pendingReview,
      item,
      info,
    )
    if (!next) return
    migrateDraft(next)
    if (info.deployedSha && info.reviewHeadSha === item.sha) {
      say(
        item.intent === "unpublish"
          ? "공개 취소가 병합됐습니다. 실제 배포 상태를 확인하세요."
          : "기존 URL을 유지한 글 수정 상태로 전환했습니다.",
      )
      void refreshNotes()
    } else if (info.deployedSha) {
      say("다른 버전이 병합됐습니다. 작성 내용을 보존했습니다. 최신 글과 비교하세요.", true)
      void refreshNotes()
    } else say("발행 요청이 닫혔습니다. 작성 내용을 보존했습니다.", true)
  }

  async function checkPublication(polls = 0, settle = false) {
    clearTimeout(publicationTimer)
    const item = lastPublication
    if (!item) return
    field("publication").hidden = false
    field("publish-sha").textContent = "GitHub 커밋 " + item.sha
    try {
      const info = await api("status", { query: item })
      if (item !== lastPublication) return
      mergedReceipt =
        info.deployedSha && !["unpublish", "withdraw"].includes(item.intent) ? item : null
      field("open-published-edit").hidden = !mergedReceipt
      if (!working || settle) settlePublication(item, info)
      field("publish-sha").textContent = info.deployedSha
        ? "운영 커밋 " + info.deployedSha
        : "GitHub 커밋 " + item.sha
      const failure =
        Object.hasOwn(failureHelp, info.failureStage) && failureHelp[info.failureStage]
      const withdrawalStage = {
        queued: "공개 취소가 병합됐습니다. 배포를 기다리고 있습니다.",
        autoMergePending: "공개 취소 검사 중입니다. 통과하면 자동으로 배포합니다.",
        review: "공개 취소 검토 요청을 확인하세요. 아직 공개 상태일 수 있습니다.",
        deploying: "공개 취소 배포 및 기존 URL 차단을 확인하고 있습니다.",
        reviewCheckFailed: "공개 취소 검사에 실패했습니다. 기존 글은 계속 공개될 수 있습니다.",
        deploymentFailed: "공개 취소 배포에 실패했습니다. 기존 글은 계속 공개될 수 있습니다.",
      }
      const autoMergeHelp = {
        disabled: "GitHub에 글을 보존했습니다. 저장소의 Allow auto-merge 설정을 활성화해야 합니다.",
        policy: "글을 보존했습니다. 운영 보호 규칙을 확인해야 자동 병합할 수 있습니다.",
      }
      field("publish-status").textContent =
        ((failure && "GitHub에 저장했습니다. " + failure) ||
          (["unpublish", "withdraw"].includes(item.intent) && withdrawalStage[info.state]) ||
          (info.state === "review" && autoMergeHelp[item.autoMerge]) ||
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
      const needsSettlement = pendingReview?.sha === item.sha && Boolean(info.deployedSha)
      if ((!finalStages.has(info.state) || needsSettlement) && polls < 30) {
        publicationTimer = setTimeout(() => checkPublication(polls + 1), 6000)
      }
    } catch (error) {
      if (item === lastPublication) {
        field("publish-status").textContent =
          "GitHub에 저장한 커밋의 발행 상태를 조회하지 못했습니다. " + error.message
      }
    }
  }

  async function withdrawPublic() {
    if (
      !production ||
      !privateReady ||
      isPrivate() ||
      !currentPath ||
      !revision ||
      dirty ||
      pendingReview ||
      openedNote?.editable === false
    )
      throw new Error("저장된 공개 글을 열고 변경 사항을 먼저 정리하세요.")
    const selection = { path: currentPath, revision }
    const plan = await api("private-prepare-withdrawal", { data: selection })
    if (
      plan.source?.path !== selection.path ||
      plan.source?.revision !== selection.revision ||
      typeof plan.approval !== "string" ||
      !Array.isArray(plan.files) ||
      !Array.isArray(plan.routes) ||
      !Number.isSafeInteger(plan.expiresAt)
    )
      throw new Error("삭제 계획이 선택한 공개 글과 일치하지 않습니다.")
    if (
      !confirm(
        "공개 → 비공개 전환 검토\n\n" +
          "비공개 전용 저장소에 원문을 백업하고 편집용 초안을 저장합니다. " +
          "아래 파일의 삭제 PR을 만들며, 병합 및 배포 전에는 공개 상태입니다. " +
          "기존 공개 Git 이력과 외부 복사본은 남을 수 있습니다.\n\n" +
          plan.files.map((file) => file.path).join("\n") +
          "\n\n기존 공개 주소:\n" +
          plan.routes.join("\n") +
          "\n\n백업 및 삭제 검토 요청을 승인하시겠습니까?",
      )
    )
      return
    if (
      currentPath !== selection.path ||
      revision !== selection.revision ||
      dirty ||
      Date.now() >= plan.expiresAt
    )
      throw new Error("공개 글 또는 승인 상태가 변경되었습니다. 다시 검토하세요.")
    const result = await api("private-withdraw", {
      data: { ...selection, approval: plan.approval, confirmWithdrawal: true },
    })
    // Only public receipt fields may reach the public status endpoint.
    lastPublication = {
      sha: result.sha,
      path: result.path,
      revision: result.revision,
      route: result.route,
      review: result.review,
      reviewRef: result.reviewRef,
      intent: "withdraw",
      autoMerge: "manual",
    }
    try {
      sessionStorage.setItem(publicationKey, JSON.stringify(lastPublication))
    } catch {
      // The public review remains in GitHub.
    }
    mergedReceipt = null
    field("open-published-edit").hidden = true
    say("비공개 원본을 저장했습니다. 공개 원문 삭제 PR의 검토와 병합이 필요합니다.")
    void checkPublication()
    await refreshPrivate()
    const archived = await api("private-note", { query: { id: result.privateId } })
    populate(archived)
    showPanel("writing")
    await refreshNotes()
  }

  async function publishPrivate() {
    if (
      !production ||
      !privateReady ||
      !isPrivate() ||
      !privateId ||
      !privateRevision ||
      dirty ||
      currentPath ||
      pendingReview
    )
      throw new Error("저장된 비공개 글을 열고 수정 내용을 먼저 비공개 저장하세요.")
    const selection = { privateId, privateRevision }
    const plan = await api("private-prepare-publication", { data: selection })
    if (
      plan.privateId !== selection.privateId ||
      plan.privateRevision !== selection.privateRevision ||
      typeof plan.approval !== "string"
    )
      throw new Error("공개 발행 계획과 선택한 비공개 버전이 일치하지 않습니다.")
    if (!(await reviewPrivatePublication(plan, images))) return
    if (
      privateId !== selection.privateId ||
      privateRevision !== selection.privateRevision ||
      !isPrivate() ||
      dirty ||
      Date.now() >= plan.expiresAt
    )
      throw new Error("비공개 글 또는 승인 상태가 변경되었습니다. 다시 검토하세요.")
    const result = await api("private-publish", {
      data: { ...selection, approval: plan.approval, confirmPublic: true },
    })
    // Keep the independent draft and its revision untouched. The public receipt
    // must not participate in the ordinary editor's pending-review reconciliation.
    lastPublication = {
      sha: result.sha,
      path: result.path,
      route: result.route,
      revision: result.revision,
      review: result.review,
      reviewRef: result.reviewRef,
      autoMerge: result.autoMerge,
      intent: "private-publish",
    }
    try {
      sessionStorage.setItem(publicationKey, JSON.stringify(lastPublication))
    } catch {
      // The public review remains in GitHub.
    }
    mergedReceipt = null
    field("open-published-edit").hidden = true
    say("공개 발행을 요청했습니다. 비공개 원본은 유지됩니다.")
    void checkPublication()
    await refreshNotes()
  }

  async function submit() {
    if (pendingReview) {
      lastPublication = pendingReview
      await checkPublication(0, true)
      if (pendingReview) {
        say("기존 발행 요청이 아직 열려 있습니다. 발행 상태를 확인하세요.", true)
        return
      }
    }
    if (conversionBlocked()) throw new Error("공개·비공개 전환 기능은 아직 사용할 수 없습니다.")
    if (isPrivate()) return persistPrivate()
    if (!(await checkSlug())) {
      if (mergedReceipt?.path === field("current-path").textContent) {
        say("이미 발행한 글이라면 발행 상태의 기존 글 이어서 수정을 선택하세요.", true)
      } else say("추천 URL 이름을 적용하거나 다른 이름을 입력한 뒤 발행하세요.", true)
      return
    }
    if (
      production &&
      !confirm("이 글과 첨부를 공개 GitHub에 저장합니다. 검사를 통과하면 자동으로 발행할까요?")
    )
      return
    persistDraft()
    say("GitHub에 저장하고 있습니다.")
    const previousPath = privateId ? "private:" + privateId : currentPath
    const data = payload()
    let result
    try {
      result = await api("publish", { data })
    } catch (error) {
      if (!currentPath && error.status === 409 && error.issue?.rule === "slugCollision") {
        await checkSlug()
      } else if (error.status === 409 && error.kind !== "contentValidation") {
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
      lastPublication.autoMerge = result.autoMerge
      lastPublication.revision = result.revision
      lastPublication.route = result.route
      pendingReview = lastPublication
      field("category").disabled = true
      field("subcategory").readOnly = true
      field("slug").readOnly = true
      field("editor-heading").textContent = "발행 요청한 글"
      field("check-slug").hidden = true
      field("apply-slug").hidden = true
      dirty = false
      persistDraft(true)
      say(
        ["scheduled", "merged"].includes(result.autoMerge)
          ? "자동 발행을 요청했습니다."
          : "글을 저장했습니다. 발행 상태에서 검토 요청을 확인하세요.",
      )
    } else {
      populate({
        ...data,
        path: result.path,
        revision: result.revision,
        route: result.route,
        images: [],
      })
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
    mergedReceipt = null
    for (const id of [
      "review-link",
      "actions-link",
      "deployment-link",
      "published-link",
      "open-published-edit",
    ])
      field(id).hidden = true
    void checkPublication(0, true)
    if (manager) await manager.load()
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
    if (manager) await manager.load()
    else loadStructure(await api("registry"))
    field("workspace").hidden = false
    setView("edit")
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
    showPanel(dirty ? "writing" : "library")
    await refreshPrivate()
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
    if (!dirty && !templates.unsaved()) return
    if (pendingDraft) persistDraft()
    event.preventDefault()
    event.returnValue = true
  })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && pendingDraft) persistDraft()
  })

  field("show-library").addEventListener("click", () => showPanel("library"))
  field("show-writing").addEventListener("click", () => showPanel("writing"))
  field("toggle-library").addEventListener("click", () => {
    const open = field("workspace").dataset.panel === "writing"
    showPanel(open ? "library" : "writing")
    if (open) field("query").focus()
  })
  field("filter-toggle").addEventListener("click", (event) => {
    const options = field("list-options")
    options.hidden = !options.hidden
    event.currentTarget.setAttribute("aria-expanded", String(!options.hidden))
  })
  field("query").addEventListener("input", () => {
    clearTimeout(searchTimer)
    searchRequest?.abort()
    searchTimer = setTimeout(refreshNotes, 320)
  })
  field("filter-category").addEventListener("change", renderNotes)
  field("filter-source").addEventListener("change", renderNotes)
  field("filter-type").addEventListener("change", renderNotes)
  field("note-order").addEventListener("change", renderNotes)
  field("filter-tag").addEventListener("input", renderNotes)
  field("insert-template").addEventListener("click", () => {
    const template = templates.get(field("document-type").value)
    if (!template) return say("먼저 문서 유형을 선택하세요.", true)
    if (!field("title").value) field("title").value = template.title
    body.insert(template.body)
    markChanged()
    markdown.focus()
  })
  async function moveOrDelete(action) {
    if (!manager || !currentPath || !openedNote?.revision || !canLeave()) return
    const result = await manager.apply(action, {
      path: currentPath,
      revision: openedNote.revision,
      categoryId: field("document-destination").value,
    })
    if (!result || result.review) return
    if (action === "move") populate(await api("note", { query: { path: currentPath } }))
    else populate()
    await refreshNotes()
  }
  field("document-move").addEventListener("click", () => void run(() => moveOrDelete("move")))
  field("document-delete").addEventListener("click", () => void run(() => moveOrDelete("delete")))
  field("bulk-clear").addEventListener("click", () => {
    selectedNotes.clear()
    renderNotes()
  })
  field("bulk-move").addEventListener(
    "click",
    () =>
      void run(async () => {
        if (!manager || !selectedNotes.size || !canLeave()) return
        const result = await manager.apply("move", {
          documents: [...selectedNotes].map(([path, revision]) => ({ path, revision })),
          categoryId: field("bulk-destination").value,
        })
        if (!result) return
        const currentMoved = currentPath && selectedNotes.has(currentPath)
        selectedNotes.clear()
        if (currentMoved && !result.review)
          populate(await api("note", { query: { path: currentPath } }))
        await refreshNotes()
      }),
  )
  field("category").addEventListener("change", updateSubcategories)
  field("visibility").addEventListener("change", () => {
    visibilityChanged()
    markChanged()
  })
  for (const id of ["category", "subcategory", "slug"]) {
    field(id).addEventListener("input", () => {
      suggestedSlug = null
      field("slug-status").textContent = ""
      field("apply-slug").hidden = true
    })
  }
  field("check-slug").addEventListener("click", () => void run(checkSlug))
  field("apply-slug").addEventListener("click", () => {
    if (working || currentPath || pendingReview || !suggestedSlug) return
    const old = field("slug").value
    const next = suggestedSlug
    try {
      const changed = rebaseAttachments(body.read(), images, old, next)
      body.reset(changed.markdown)
      images = changed.attachments
      field("slug").value = next
      suggestedSlug = null
      field("apply-slug").hidden = true
      field("slug-status").textContent = "추천 URL 이름을 적용했습니다. 본문과 첨부를 확인하세요."
      markChanged()
      persistDraft()
    } catch (error) {
      say(error.message, true)
    }
  })
  field("private-login")?.addEventListener("click", (event) => {
    if (working || !canLeave()) event.preventDefault()
  })
  field("new-private").addEventListener("click", () => {
    if (working || !canLeave()) return
    populate({ visibility: "private" })
    showPanel("writing")
    field("title").focus()
  })
  field("new-note").addEventListener("click", () => {
    if (working) return
    if (currentPath || privateId) {
      if (!canLeave()) return
      if (!openDraft(null)) populate()
    }
    showPanel("writing")
    field("title").focus()
  })
  field("notes").addEventListener("click", async (event) => {
    const path = event.target.closest("button[data-path]")?.dataset.path
    if (!path || working) return
    if (path !== currentPath || privateId) {
      await run(async () => {
        if (!canLeave()) return
        if (!openDraft(path)) populate(await api("note", { query: { path } }))
        say("")
      })
      if (path !== currentPath) return
    }
    showPanel("writing")
    const heading = field("editor-heading")
    if (!compactWorkspace.matches && field("writing").getBoundingClientRect().top < 0)
      field("writing").scrollIntoView({ block: "start" })
    heading.focus({ preventScroll: true })
  })
  field("logout").addEventListener("click", () =>
    run(async () => {
      if (!templates.canLeave() || !canLeave()) return
      await api("logout", { data: {} })
      dirty = false
      templates.discard()
      location.replace("/api/admin")
    }),
  )
  for (const input of form.querySelectorAll(
    "#title, #category, #subcategory, #slug, #tags, #description, #document-type, #document-status, #document-created, #document-published, #document-listing, #document-aliases, #document-order, #document-series, #document-series-order, #document-references, #markdown",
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
    visibilityChanged()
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
      if (pendingReview) {
        say("발행 요청이 열려 있습니다. 발행 상태를 먼저 확인하세요.", true)
        return
      }
      if (!confirm("이 탭의 임시 글을 삭제할까요?")) return
      const original =
        privateId && production && privateRevision
          ? await api("private-note", { query: { id: privateId } })
          : currentPath
            ? await api("note", { query: { path: currentPath } })
            : undefined
      sessionStorage.removeItem(draftKey(privateId ? "private:" + privateId : currentPath))
      sessionStorage.removeItem(activeKey)
      populate(original)
    }),
  )
  field("open-published-edit").addEventListener("click", () =>
    run(async () => {
      const item = mergedReceipt
      if (!item) return
      if (pendingReview) {
        await checkPublication(0, true)
        if (pendingReview) return
      }
      if (!currentPath && field("current-path").textContent === item.path) {
        latest = await api("note", { query: { path: item.path } })
        if (latest.path !== item.path || latest.editable === false) return
        recoveryPath = item.path
        field("conflict").hidden = false
        field("latest-markdown").value = latest.markdown
        field("latest-panel").hidden = false
        field("resolve-conflict").hidden = false
        say("이미 발행한 글입니다. 최신 내용과 비교한 후 같은 URL로 수정할 수 있습니다.")
      } else {
        if (!canLeave()) return
        if (!openDraft(item.path)) populate(await api("note", { query: { path: item.path } }))
      }
      showPanel("writing")
    }),
  )
  field("review-conflict").addEventListener("click", () =>
    run(async () => {
      const path = currentPath ?? recoveryPath ?? field("current-path").textContent
      latest = await api("note", { query: { path } })
      field("latest-markdown").value = latest.markdown
      field("latest-panel").hidden = false
      field("resolve-conflict").hidden = !currentPath && !recoveryPath
      if (!currentPath && !recoveryPath)
        say("이미 사용 중인 URL 이름입니다. 새 글에 다른 이름을 사용하세요.", true)
    }),
  )
  field("resolve-conflict").addEventListener("click", () => {
    if (!latest || !confirm("최신 GitHub 내용을 검토하고 필요한 변경을 편집기에 합쳤습니까?"))
      return
    if (!currentPath && recoveryPath && latest.path === recoveryPath) {
      migrateDraft({
        ...payload(),
        path: latest.path,
        revision: latest.revision,
        route: latest.route,
        attachments: images,
        localDraft: true,
      })
    } else if (currentPath && latest.path === currentPath) revision = latest.revision
    else return
    latest = undefined
    field("conflict").hidden = true
    markChanged()
    persistDraft()
    say("저장 기준을 최신 버전으로 변경했습니다. 검토 후 다시 저장하세요.")
  })
  field("private-publish-review")?.addEventListener("click", () => void run(publishPrivate))
  field("private-withdraw-review")?.addEventListener("click", () => void run(withdrawPublic))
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
