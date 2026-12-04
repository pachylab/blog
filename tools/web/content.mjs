import { createHash } from "node:crypto"
import { visit } from "unist-util-visit"
import { parser, renderMarkdown } from "./markdown.mjs"

import { CmsError, ContentValidationError, safeSha } from "./cms-error.mjs"
import { assertTreeParents, createGitContentStore, isRegularFile } from "./git-content-store.mjs"
import { readRegistry } from "./registry-state.mjs"
import { previewTarget } from "./targets.mjs"
import { scheduleAutomaticPublication } from "./auto-publish.mjs"
import { publicationFiles } from "./auto-publish-scope.mjs"
import { editableMetadata, legacyDocumentId, MetadataIssue } from "../content/metadata.mjs"
import { readContentMarkdown, serializeContentMarkdown } from "../content/frontmatter.mjs"
import { checkAttachment, detectImageExtension } from "../content/attachments.mjs"
import { ContentIssue, maxDocumentBytes, validateAuthorMarkdown } from "../content/validate.mjs"
import {
  categoryForFile,
  isCategoryVisible,
  publicationPath,
  registry as defaultRegistry,
  sourceForFile,
} from "../content/registry.mjs"

export { CmsError } from "./cms-error.mjs"
export { repositoryId } from "./targets.mjs"

export const maxInput = 4_200_000
const ignored = new Set(["private", "templates", "meta", "_drafts", "media"])
const component = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._-]*$/u
const slug = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/
const maxMarkdown = maxDocumentBytes
const maxAssets = 2_900_000
const maxImage = 2_000_000

export function asContentError(error) {
  if (!(error instanceof ContentIssue)) return error
  const problem = new ContentValidationError(error.status, error.message)
  problem.issue = { file: error.file, line: error.line, rule: error.rule }
  return problem
}

export function prepareNoteFile(data, body, file) {
  try {
    validateAuthorMarkdown(body, { file })
  } catch (error) {
    throw asContentError(error)
  }
  const raw = serializeContentMarkdown(data, body)
  if (Buffer.byteLength(raw) > maxMarkdown)
    throw new ContentValidationError(
      413,
      file + "의 메타데이터와 본문을 합쳐 250 KB까지 저장할 수 있습니다. 본문을 나누어 저장하세요.",
    )
  return raw
}

export function metadataValidationError(error, file, status = 400) {
  if (!(error instanceof MetadataIssue)) return error
  const problem = new ContentValidationError(status, file + " — " + error.message)
  problem.issue = { file, line: null, rule: "metadata." + error.field.split(" ", 1)[0] }
  return problem
}

export function github(token, request = fetch) {
  return async (path, method = "GET", data) => {
    const result = await request("https://api.github.com" + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    })
    if (!result.ok) throw new CmsError(result.status, "GitHub 요청이 실패했습니다.")
    return result.status === 204 ? null : result.json()
  }
}

export function validNote(name) {
  if (
    typeof name !== "string" ||
    !name.startsWith("content/") ||
    !name.endsWith(".md") ||
    name.length > 300
  )
    return false
  const parts = name.slice("content/".length, -3).split("/")
  return parts.every(
    (part) =>
      component.test(part) &&
      !part.endsWith(".") &&
      !part.endsWith(" ") &&
      !ignored.has(part.toLowerCase()),
  )
}

export function requireWritableSource(registry, path) {
  const source = sourceForFile(registry, path)
  if (!source?.enabled || !source.publish || source.access !== "edit") {
    throw new CmsError(403, "유효한 공개·편집 가능 콘텐츠 소스를 선택하세요.")
  }
  return source
}

export function notePath(input, registry) {
  if (input.path) {
    if (!validNote(input.path) || !sourceForFile(registry, input.path)?.enabled)
      throw new ContentValidationError(400, "편집 가능한 Markdown 경로를 선택하세요.")
    return input.path
  }
  const category = registry.categories.find((item) => item.id === input.category)
  if (
    !category ||
    !isCategoryVisible(registry, category) ||
    typeof input.slug !== "string" ||
    input.slug.length > 80 ||
    !slug.test(input.slug)
  ) {
    throw new ContentValidationError(400, "카테고리와 영문 소문자 URL 이름을 확인하세요.")
  }
  const subcategory = input.subcategory ?? ""
  if (typeof subcategory !== "string" || subcategory.length > 100) {
    throw new ContentValidationError(400, "하위 카테고리 경로를 확인하세요.")
  }
  const folders = subcategory ? subcategory.split("/") : []
  if (folders.length > 5 || folders.some((part) => !slug.test(part) || ignored.has(part))) {
    throw new ContentValidationError(400, "하위 카테고리에 영문 소문자, 숫자, 하이픈을 사용하세요.")
  }
  const path = [category.path, ...folders, input.slug + ".md"].join("/")
  if (!validNote(path))
    throw new ContentValidationError(400, "편집 가능한 Markdown 경로를 선택하세요.")
  if (requireWritableSource(registry, path).id !== category.sourceId)
    throw new ContentValidationError(400, "카테고리 저장 경로가 지정된 소스 안에 있어야 합니다.")
  return path
}

function previewBody(value) {
  if (typeof value !== "string" || Buffer.byteLength(value) > maxMarkdown) {
    throw new ContentValidationError(400, "Markdown은 250 KB까지 입력할 수 있습니다.")
  }
  return value
}

function image(bytes, file) {
  if (
    typeof bytes !== "string" ||
    bytes.length > Math.ceil(maxImage / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)
  ) {
    throw new ContentValidationError(400, "2 MB 이하 이미지를 첨부하세요.")
  }
  const data = Buffer.from(bytes, "base64")
  if (data.length === 0 || data.length > maxImage || data.toString("base64") !== bytes) {
    throw new ContentValidationError(400, "이미지 형식이나 크기를 확인하세요.")
  }
  let ext
  try {
    ext = detectImageExtension(data)
    checkAttachment("image." + ext, data)
  } catch (error) {
    throw asContentError(error)
  }
  const mime = "image/" + (ext === "jpg" ? "jpeg" : ext)
  const name = createHash("sha256").update(data).digest("hex").slice(0, 32) + "." + ext
  const [parent, post] = [file.slice(0, file.lastIndexOf("/")), file.split("/").at(-1).slice(0, -3)]
  const relative = "./media/" + encodeURIComponent(post) + "/" + name
  return { path: parent + "/media/" + post + "/" + name, relative, bytes, mime, size: data.length }
}

export function images(input, file) {
  const values = input.images ?? []
  if (!Array.isArray(values) || values.length > 12)
    throw new ContentValidationError(400, "첨부 이미지 목록을 확인하세요.")
  const assets = new Map()
  let size = 0
  for (const bytes of values) {
    const asset = image(bytes, file)
    if (assets.has(asset.path)) continue
    size += asset.size
    if (size > maxAssets)
      throw new ContentValidationError(413, "한 번에 추가할 수 있는 이미지 용량은 2.9 MB입니다.")
    assets.set(asset.path, asset)
  }
  return [...assets.values()]
}

export function attachment(input, registry = defaultRegistry) {
  const path = notePath(input, registry)
  requireWritableSource(registry, path)
  const result = image(input.bytes, path)
  return { relative: result.relative, size: result.size }
}

export function postUrl(file) {
  const parts = file.slice("content/".length, -3).split("/")
  const folder = parts.at(-1) === "index"
  if (folder) parts.pop()
  if (!parts.length) return "/blog/"
  const slugPart = (part) =>
    encodeURIComponent(
      part
        .replace(/\s/g, "-")
        .replace(/&/g, "-and-")
        .replace(/%/g, "-percent")
        .replace(/\?/g, "")
        .replace(/#/g, ""),
    )
  return "/blog/" + parts.map(slugPart).join("/") + (folder ? "/" : "")
}

export function publicNoteUrl(registry, path, metadata = {}) {
  const projected = publicationPath(registry, path, metadata)
  return postUrl("content/" + projected)
}

export function publicNoteAliases(registry, path, data) {
  const source = data.aliases ?? data.alias ?? []
  const aliases = (Array.isArray(source) ? source : String(source).split(","))
    .map((alias) => String(alias).trim().replace(/^\//, ""))
    .filter(Boolean)
    .map((alias) => "/blog/" + alias.replace(/\/index$/, "/"))
  const original = publicNoteUrl(registry, path)
  if (data.permalink && original !== publicNoteUrl(registry, path, data)) aliases.push(original)
  return [...new Set(aliases)]
}

export function routeKey(route) {
  let decoded = route
  try {
    decoded = decodeURIComponent(route)
  } catch {
    // Legacy paths can contain an unescaped percent sign.
  }
  return decoded.normalize("NFC").toLowerCase().replace(/\/$/, "")
}

export async function assertNoteRoutes(store, snapshot, path, routes) {
  const keys = routes.map(routeKey)
  if (new Set(keys).size !== keys.length)
    throw new ContentValidationError(409, "글의 공개 경로와 이전 경로가 겹칩니다.")
  const entries = [...snapshot.entries.values()].filter((entry) => {
    if (!isRegularFile(entry) || entry.path === path || !validNote(entry.path)) return false
    const source = sourceForFile(snapshot.registry, entry.path)
    return source?.enabled && source.publish
  })
  for (let index = 0; index < entries.length; index += 8) {
    await Promise.all(
      entries.slice(index, index + 8).map(async (entry) => {
        const { data } = await readNote(store, entry, { includeDrafts: true })
        if (data.draft === true || data.draft === "true") return
        const existing = [
          publicNoteUrl(snapshot.registry, entry.path, data),
          ...publicNoteAliases(snapshot.registry, entry.path, data),
        ]
        if (existing.some((route) => keys.includes(routeKey(route))))
          throw new ContentValidationError(
            409,
            "다른 문서가 사용하는 공개 경로입니다. " + entry.path,
          )
      }),
    )
  }
}

const fallbackTitle = (file) => {
  const parts = file.slice(0, -3).split("/")
  return parts.at(-1) === "index" ? parts.at(-2) : parts.at(-1)
}

export async function readNote(store, entry, { includeDrafts = false } = {}) {
  if (!isRegularFile(entry)) throw new CmsError(404, "Markdown 글을 찾을 수 없습니다.")
  if (entry.size > maxMarkdown)
    throw new CmsError(413, "온라인 편집기에서 열 수 있는 글 크기를 초과했습니다.")
  const { revision, text } = await store.readBlob(entry)
  let data
  try {
    data = readContentMarkdown(text, { file: entry.path })
  } catch (error) {
    throw asContentError(error)
  }
  if (!includeDrafts && (data.data.draft === true || data.data.draft === "true"))
    throw new CmsError(404, "공개 준비 중인 Markdown 글을 찾을 수 없습니다.")
  return { ...data, revision }
}

function noteDetails(registry, path, data) {
  const source = sourceForFile(registry, path)
  const category = categoryForFile(registry, path, data.categoryId)
  return {
    categoryId: category?.id ?? null,
    categoryLabel: category?.name,
    sourceId: source?.id ?? null,
    editable: source?.enabled === true && source.publish === true && source.access === "edit",
    route: publicNoteUrl(registry, path, data),
    contentId: data.contentId ?? legacyDocumentId(path),
    type: data.type,
    status: data.status,
    order: data.order,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    created: data.created,
    published: data.published,
  }
}

function noteDate(meta) {
  return (
    [meta.modified, meta.updated, meta.created, meta.date]
      .map((date) => (typeof date === "string" ? date : ""))
      .map((date) => date.slice(0, 10))
      .find((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) ?? null
  )
}

export async function listNotes(api, query = "", target = previewTarget) {
  const search = query.trim().toLocaleLowerCase("ko").slice(0, 160)
  const store = createGitContentStore(api, target)
  const { entries, registry } = await readRegistry(store)
  const files = [...entries.values()]
    .filter(
      (entry) =>
        isRegularFile(entry) &&
        validNote(entry.path) &&
        entry.size <= maxMarkdown &&
        sourceForFile(registry, entry.path)?.enabled,
    )
    .sort((a, b) => a.path.localeCompare(b.path))
  const notes = []
  for (let index = 0; index < files.length; index += 8) {
    const group = await Promise.all(
      files.slice(index, index + 8).map(async (entry) => {
        const path = entry.path
        const category = path.split("/").slice(1, -1).join("/")
        try {
          const { data, content, revision } = await readNote(store, entry)
          const title = String(data.title ?? fallbackTitle(path))
          if (
            search &&
            ![title, path, content].some((value) => value.toLocaleLowerCase("ko").includes(search))
          )
            return null
          return {
            path,
            title,
            category,
            revision,
            modified: noteDate(data),
            ...noteDetails(registry, path, data),
          }
        } catch (error) {
          if (error instanceof CmsError && error.status === 404) return null
          throw error
        }
      }),
    )
    notes.push(...group.filter(Boolean))
  }
  return notes.sort(
    (a, b) => (b.modified ?? "").localeCompare(a.modified ?? "") || a.path.localeCompare(b.path),
  )
}

export async function openNote(api, path, target = previewTarget) {
  if (!validNote(path)) throw new CmsError(400, "편집 가능한 Markdown 경로를 선택하세요.")
  const store = createGitContentStore(api, target)
  const { entries, registry } = await readRegistry(store)
  if (!sourceForFile(registry, path)?.enabled)
    throw new CmsError(404, "등록된 콘텐츠 소스에서 글을 찾을 수 없습니다.")
  const note = await readNote(store, entries.get(path))
  return {
    path,
    title: String(note.data.title ?? fallbackTitle(path)),
    markdown: note.content,
    revision: note.revision,
    ...noteDetails(registry, path, note.data),
    metadata: Object.fromEntries(
      [
        "description",
        "type",
        "status",
        "created",
        "modified",
        "published",
        "listing",
        "aliases",
        "order",
        "series",
        "seriesOrder",
        "references",
      ]
        .filter((key) => Object.hasOwn(note.data, key))
        .map((key) => [key, note.data[key]]),
    ),
  }
}

export async function preview(input, target = previewTarget, registry = defaultRegistry) {
  const body = previewBody(input.markdown)
  let path
  if (input.path || input.images?.length) {
    path = notePath(input, registry)
  } else {
    try {
      path = notePath(input, registry)
    } catch {
      // An unfinished title or slug can still be previewed.
      const category = registry.categories.find((item) => item.id === input.category)
      path = category ? category.path + "/preview.md" : "content/preview.md"
    }
  }
  const attachments = new Map(images(input, path).map((item) => [item.relative, item]))
  return renderMarkdown(body, {
    base: publicNoteUrl(registry, path),
    attachments,
    imageOrigin: target.mode === "production" ? target.blogOrigin : undefined,
  })
}

export async function suggestNoteSlug(api, input, target = previewTarget) {
  const store = createGitContentStore(api, target)
  const snapshot = await readRegistry(store)
  const { entries, registry } = snapshot
  const path = notePath(
    { category: input.category, subcategory: input.subcategory, slug: input.slug },
    registry,
  )
  assertTreeParents(path, entries)
  const occupied = new Set([...entries.keys()].map(routeKey))
  const routes = new Set(registry.categories.map((item) => routeKey("/blog/" + item.urlPath)))
  for (const entry of entries.values()) {
    if (!isRegularFile(entry) || !validNote(entry.path)) continue
    const source = sourceForFile(registry, entry.path)
    if (!source?.enabled || !source.publish) continue
    const { data } = await readNote(store, entry, { includeDrafts: true })
    routes.add(routeKey(publicNoteUrl(registry, entry.path, data)))
    for (const alias of publicNoteAliases(registry, entry.path, data)) routes.add(routeKey(alias))
  }
  const available = (candidate) =>
    !occupied.has(routeKey(candidate)) && !routes.has(routeKey(publicNoteUrl(registry, candidate)))
  if (available(path)) return { available: true, slug: input.slug, path }
  for (let i = 2; i <= 100; i++) {
    const suffix = "-" + i
    const slug = input.slug.slice(0, 80 - suffix.length).replace(/-+$/, "") + suffix
    const candidate = notePath(
      { category: input.category, subcategory: input.subcategory, slug },
      registry,
    )
    if (available(candidate)) return { available: false, slug, path: candidate }
  }
  throw new ContentValidationError(
    409,
    "사용 가능한 URL 이름을 찾지 못했습니다. 직접 다른 이름을 입력하세요.",
  )
}

export async function planPublication(api, input, now = Date.now(), target = previewTarget) {
  if (input.visibility !== undefined && input.visibility !== "public")
    throw new ContentValidationError(400, "비공개 글은 공개 저장소에 발행할 수 없습니다.")
  const body = input.markdown
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 160) {
    throw new ContentValidationError(400, "제목은 1~160자로 입력하세요.")
  }
  if (
    !Array.isArray(input.tags) ||
    input.tags.length > 20 ||
    input.tags.some(
      (tag) =>
        typeof tag !== "string" ||
        tag.length > 48 ||
        !tag
          .trim()
          .split("/")
          .every(
            (part) => /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._+-]*$/u.test(part) && part === part.trim(),
          ),
    )
  ) {
    throw new ContentValidationError(
      400,
      "태그는 글자나 숫자로 시작하고 각 48자, 최대 20개까지 입력하세요.",
    )
  }
  const store = createGitContentStore(api, target)
  await store.ensureWritable()
  const snapshot = await readRegistry(store)
  const { entries, head, registry } = snapshot
  const path = notePath(input, registry)
  requireWritableSource(registry, path)
  assertTreeParents(path, entries)
  const entry = entries.get(path)
  if (input.path && !entry) throw new CmsError(404, "편집할 기존 문서를 찾을 수 없습니다.")
  if (!input.path && [...entries.keys()].some((key) => routeKey(key) === routeKey(path))) {
    const conflict = new ContentValidationError(
      409,
      "이미 사용 중인 URL 이름입니다. 다른 이름을 선택하세요.",
    )
    conflict.issue = { file: path, line: null, rule: "slugCollision" }
    throw conflict
  }
  if (entry && !isRegularFile(entry))
    throw new CmsError(409, "기존 경로를 일반 Markdown 파일과 충돌 없이 저장할 수 없습니다.")
  const expectedRevision = input.revision == null ? null : safeSha(input.revision)
  if ((entry?.sha ?? null) !== expectedRevision) {
    throw new CmsError(
      409,
      "GitHub에 더 최신 글이 있습니다. 현재 내용을 보관한 뒤 최신 글을 다시 열어 주세요.",
    )
  }
  const previous =
    entry && (await readNote(store, entry, { includeDrafts: input.restorePrivate === true }))
  const restoring = previous && (previous.data.draft === true || previous.data.draft === "true")
  if (restoring && (!input.path || input.restorePrivate !== true))
    throw new CmsError(409, "저장한 비공개 글을 열어 다시 공개하세요.")
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now)
  let data
  try {
    const newId =
      "doc-" +
      createHash("sha256")
        .update(head + "\0" + path)
        .digest("hex")
        .slice(0, 40)
    const basis = previous ? { ...previous.data } : { contentId: newId }
    if (restoring) delete basis.draft
    data = editableMetadata(basis, input, {
      isNew: !previous,
      date: today,
      file: path,
    })
  } catch (error) {
    throw metadataValidationError(error, path)
  }
  if (!previous && input.category) data.categoryId = input.category
  const route = publicNoteUrl(registry, path, data)
  const aliases = publicNoteAliases(registry, path, data)
  const previousAliases = previous ? publicNoteAliases(registry, path, previous.data) : []
  if (previousAliases.some((alias) => !aliases.includes(alias)))
    throw new ContentValidationError(409, "기존 공개 별칭은 삭제할 수 없습니다.")
  if (!previous || restoring || aliases.length !== previousAliases.length) {
    const routes = [route, ...aliases]
    for (const category of registry.categories) {
      if (
        routes.some((value) => routeKey(value) === routeKey("/blog/" + category.urlPath)) &&
        path !== category.path + "/index.md"
      )
        throw new ContentValidationError(409, "등록된 카테고리가 사용하는 공개 경로입니다.")
    }
    await assertNoteRoutes(store, snapshot, path, routes)
  }
  const raw = prepareNoteFile(data, body, path)
  const references = new Set()
  const imageIdentifiers = new Set()
  const definitions = new Map()
  visit(parser.parse(body), (node) => {
    if (node.type === "image") references.add(node.url)
    if (node.type === "imageReference") imageIdentifiers.add(node.identifier)
    if (node.type === "definition" && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url)
    }
  })
  for (const identifier of imageIdentifiers) references.add(definitions.get(identifier))
  const assets = images(input, path).filter((asset) => references.has(asset.relative))
  const additions = []
  for (const asset of assets) {
    assertTreeParents(asset.path, entries)
    const current = entries.get(asset.path)
    if (current && !isRegularFile(current))
      throw new ContentValidationError(409, "이미지 경로에 다른 항목이 있습니다.")
    if (current) {
      const { bytes } = await store.readBlobBytes(current)
      if (!bytes.equals(Buffer.from(asset.bytes, "base64")))
        throw new ContentValidationError(409, "이미지 버전이 일치하지 않습니다.")
    } else additions.push(asset)
  }
  return { snapshot, path, route, aliases, raw, assets, additions, expectedRevision }
}

// A plan contains only validated data and a pinned public snapshot. Planning
// performs no Git writes; only the server-side caller may execute the plan.
export async function commitPublication(api, target, plan, { recheck = true } = {}) {
  const { snapshot, path, route, raw, additions, expectedRevision } = plan
  const { entries, head } = snapshot
  const store = createGitContentStore(api, target)
  if (recheck) {
    const live = await store.snapshot()
    if (live.head !== head)
      throw new CmsError(409, "운영 브랜치가 변경되었습니다. 다시 검토하세요.")
    await store.ensureWritable()
  }
  const files = []
  for (const asset of additions) {
    const sha = await store.createBlob(asset.bytes)
    files.push({ path: asset.path, mode: "100644", type: "blob", sha })
  }
  const revision = await store.createBlob(Buffer.from(raw).toString("base64"))
  if (revision !== expectedRevision)
    files.push({ path, mode: "100644", type: "blob", sha: revision })
  if (files.length === 0) return { sha: head, revision, path, route, unchanged: true }
  const automatic =
    target.mode === "production" &&
    publicationFiles(
      path,
      files.map((file) => ({
        ...file,
        status: entries.has(file.path) ? "modified" : "added",
      })),
    )
  const saved = await store.commit(snapshot, files, "Publish " + path.slice("content/".length), {
    automatic,
  })
  const record = { revision, path, route, unchanged: false, ...saved }
  if (target.mode === "production" && saved.review) {
    record.autoMerge = automatic
      ? await scheduleAutomaticPublication(api, target, record, files, head)
      : "manual"
  }
  return record
}

export async function publish(api, input, now = Date.now(), target = previewTarget) {
  const plan = await planPublication(api, input, now, target)
  return commitPublication(api, target, plan, { recheck: false })
}
