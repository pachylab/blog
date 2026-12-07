import { createHash } from "node:crypto"
import { posix } from "node:path"
import { visit } from "unist-util-visit"
import { documentTypes, legacyDocumentId, validateMetadata } from "../content/metadata.mjs"
import {
  categoryForFile,
  isCategoryVisible,
  publicationPath,
  registryPath,
  sourceForFile,
  validateRegistry,
} from "../content/registry.mjs"
import { CmsError, safeSha } from "./cms-error.mjs"
import {
  assertNoteRoutes,
  metadataValidationError,
  prepareNoteFile,
  publicNoteAliases,
  publicNoteUrl,
  readNote,
  requireWritableSource,
  validNote,
} from "./content.mjs"
import { assertTreeParents, createGitContentStore, isRegularFile } from "./git-content-store.mjs"
import { readRegistry } from "./registry-state.mjs"
import { readTemplates } from "./online-templates.mjs"
import { parser } from "./markdown.mjs"
import {
  pagesOrigin,
  previewTarget,
  productionTarget,
  repository,
  repositoryId,
} from "./targets.mjs"

const jsonBlob = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n").toString("base64")
const file = (path, sha) => ({ path, mode: "100644", type: "blob", sha })
async function structureResult(store, state) {
  const { researchTemplates, templateRevision } = await readTemplates(store, state.entries)
  return {
    registry: state.registry,
    revision: state.revision,
    head: state.head,
    documentTypes,
    researchTemplates,
    templateRevision,
  }
}

export async function getStructure(api, target) {
  const store = createGitContentStore(api, target)
  return structureResult(store, await readRegistry(store))
}

function confirmPlan(state, input, plan) {
  const confirmation = createHash("sha256")
    .update(JSON.stringify([state.head, plan]))
    .digest("hex")
  if (input.dryRun === true) return { plan, confirmation }
  if (input.confirmation !== confirmation)
    throw new CmsError(409, "변경 내용을 다시 확인한 뒤 저장하세요.")
  return null
}

function requireRevision(state, input) {
  if (input.expectedRevision !== state.revision || input.expectedHead !== state.head) {
    throw new CmsError(409, "GitHub 콘텐츠 구조가 바뀌었습니다. 새로고침한 뒤 다시 시도하세요.")
  }
}

function validateStructure(registry) {
  try {
    validateRegistry(registry)
  } catch (error) {
    throw new CmsError(400, error.message)
  }
}

const listEditablePaths = (entries) =>
  [...entries.values()].filter((entry) => isRegularFile(entry) && validNote(entry.path))

async function categoryHasNotes(store, state, category) {
  for (const entry of listEditablePaths(state.entries)) {
    if (entry.path.startsWith(category.path + "/")) return true
    const { data } = await readNote(store, entry, { includeDrafts: true })
    if (categoryForFile(state.registry, entry.path, data.categoryId)?.id === category.id)
      return true
  }
  return false
}

async function planRegistry(store, state, input) {
  const next = structuredClone(state.registry)
  const section =
    input.kind === "source" ? "sources" : input.kind === "category" ? "categories" : null
  if (!section || !["save", "remove", "shift", "place"].includes(input.operation)) {
    throw new CmsError(400, "콘텐츠 구조 작업을 선택하세요.")
  }
  const rows = next[section]
  const previous = rows.find((row) => row.id === input.id)
  if (input.operation === "shift" || input.operation === "place") {
    const anchor = rows.find((row) => row.id === input.siblingId)
    const parentId = input.operation === "place" ? anchor?.parentId : previous?.parentId
    if (
      !previous ||
      (input.operation === "shift" && ![-1, 1].includes(input.direction)) ||
      (input.operation === "place" &&
        (!anchor || anchor === previous || !["before", "after"].includes(input.placement)))
    )
      throw new CmsError(400, "이동할 항목과 방향을 선택하세요.")
    const siblings = rows
      .filter((row) => row.parentId === parentId)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    const index = siblings.indexOf(previous)
    const target = input.operation === "shift" ? siblings[index + input.direction] : anchor
    if (!target) throw new CmsError(409, "이 방향으로 더 이동할 수 없습니다.")
    if (index >= 0) siblings.splice(index, 1)
    const after = input.operation === "shift" ? input.direction === 1 : input.placement === "after"
    const destination = siblings.indexOf(target) + (after ? 1 : 0)
    siblings.splice(destination, 0, previous)
    if (input.kind === "category") previous.parentId = parentId
    siblings.forEach((row, position) => {
      row.order = (position + 1) * 10
    })
    validateStructure(next)
    return next
  }
  if (input.kind === "source") {
    const notes = listEditablePaths(state.entries)
    const populated = notes.some(
      (item) => sourceForFile(state.registry, item.path)?.id === input.id,
    )
    if (input.operation === "remove") {
      if (populated || next.categories.some((category) => category.sourceId === input.id)) {
        throw new CmsError(409, "등록된 카테고리나 문서가 있는 소스는 삭제할 수 없습니다.")
      }
    } else {
      const { name, description, order, enabled, publish, access, root, urlPrefix } =
        input.value ?? {}
      if (previous && populated && (!enabled || !publish) && previous.enabled && previous.publish) {
        throw new CmsError(409, "기존 글이나 URL이 있는 소스의 공개를 중단할 수 없습니다.")
      }
      const source = {
        id: input.id,
        name,
        description,
        order,
        enabled,
        publish,
        access,
        root: previous?.root ?? root,
        urlPrefix: previous?.urlPrefix ?? urlPrefix,
        repository,
        repositoryId,
        branches: { preview: previewTarget.branch, production: productionTarget.branch },
      }
      if (!previous && typeof source.root === "string")
        assertTreeParents(source.root + "/index.md", state.entries)
      next.sources = previous
        ? rows.map((row) => (row === previous ? source : row))
        : [...rows, source]
    }
  } else if (input.operation === "remove") {
    if (
      next.categories.some((category) => category.parentId === input.id) ||
      (previous && (await categoryHasNotes(store, state, previous)))
    ) {
      throw new CmsError(409, "하위 카테고리나 문서가 있는 카테고리는 삭제할 수 없습니다.")
    }
  } else {
    const { name, description, order, enabled, nav, parentId, sourceId, path, urlPath } =
      input.value ?? {}
    const category = {
      id: input.id,
      name,
      description,
      order,
      enabled,
      nav,
      parentId,
      sourceId: previous?.sourceId ?? sourceId,
      path: previous?.path ?? path,
      urlPath: previous?.urlPath ?? urlPath,
    }
    if (!previous && typeof category.path === "string" && typeof category.urlPath === "string") {
      assertTreeParents(category.path + "/index.md", state.entries)
      await assertNoteRoutes(store, state, category.path + "/index.md", [
        "/blog/" + category.urlPath,
      ])
    }
    next.categories = previous
      ? rows.map((row) => (row === previous ? category : row))
      : [...rows, category]
  }
  if (input.operation === "remove") {
    if (!previous) throw new CmsError(404, "삭제할 항목을 찾을 수 없습니다.")
    next[section] = rows.filter((row) => row.id !== input.id)
  }
  validateStructure(next)
  for (const entry of state.entries.values()) {
    if (!isRegularFile(entry) || !entry.path.startsWith("content/")) continue
    const before = sourceForFile(state.registry, entry.path)
    const after = sourceForFile(next, entry.path)
    if (!before?.enabled || !before.publish) continue
    if (
      !after?.enabled ||
      !after.publish ||
      publicationPath(state.registry, entry.path) !== publicationPath(next, entry.path)
    ) {
      throw new CmsError(409, "기존 파일의 공개 경로가 달라지는 구조 변경입니다. " + entry.path)
    }
  }
  return next
}

export async function changeStructure(api, input, target) {
  const store = createGitContentStore(api, target)
  await store.ensureWritable()
  const state = await readRegistry(store)
  requireRevision(state, input)
  const next = await planRegistry(store, state, input)
  const plan = {
    action: input.operation,
    kind: input.kind,
    id: input.id,
    before: state.registry[input.kind === "source" ? "sources" : "categories"].find(
      (row) => row.id === input.id,
    ),
    after: next[input.kind === "source" ? "sources" : "categories"].find(
      (row) => row.id === input.id,
    ),
  }
  if (input.operation === "shift" || input.operation === "place") {
    const section = input.kind === "source" ? "sources" : "categories"
    plan.orderChanges = next[section].flatMap((row) => {
      const previous = state.registry[section].find((item) => item.id === row.id)
      return previous && (previous.order !== row.order || previous.parentId !== row.parentId)
        ? [
            {
              id: row.id,
              before: [previous.parentId ?? null, previous.order],
              after: [row.parentId ?? null, row.order],
            },
          ]
        : []
    })
  }
  const preview = confirmPlan(state, input, plan)
  if (preview) return preview
  assertTreeParents(registryPath, state.entries)
  const structure = await structureResult(store, state)
  const revision = await store.createBlob(jsonBlob(next))
  const saved = await store.commit(state, [file(registryPath, revision)], "Update content registry")
  return { ...saved, ...structure, registry: next, revision, head: saved.sha }
}

function linkKey(value) {
  try {
    return decodeURIComponent(value)
      .normalize("NFC")
      .toLowerCase()
      .replace(/\.md$/, "")
      .replace(/\/$/, "")
  } catch {
    return value
  }
}

function incomingLinkTargets(content) {
  const targets = []
  const outsideCode = []
  let start = 0
  visit(parser.parse(content), (node) => {
    if (typeof node.url === "string") targets.push(node.url)
    if (node.type === "code" || node.type === "inlineCode") {
      outsideCode.push(content.slice(start, node.position.start.offset))
      start = node.position.end.offset
    }
  })
  outsideCode.push(content.slice(start))
  // Keep Markdown formatting in wiki labels while removing literal code examples.
  for (const match of outsideCode.join(" ").matchAll(/\[\[([^|\]#]+)[^\]]*\]\]/gu)) {
    targets.push(match[1].trim())
  }
  return targets
}

function conservativeKeys(value) {
  let decoded = value
  try {
    decoded = decodeURIComponent(value)
  } catch {
    // Preserve legacy literal paths.
  }
  const normal = posix
    .normalize(decoded)
    .normalize("NFC")
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/\.(?:md|html)$/, "")
    .replace(/\/$/, "")
  return [
    normal,
    normal.replace(/^(?:blog|content)\//, ""),
    posix.basename(normal),
  ]
}

export async function inspectIncomingLinks(
  store,
  state,
  path,
  route,
  aliases,
  report,
  protectedPaths = [],
  protectedRoutes = [],
) {
  const knownRoutes = [route, ...aliases].map(linkKey)
  const fileKeys = [
    path,
    path.slice("content/".length),
    posix.basename(path),
    ...knownRoutes.map((value) => value.replace(/^\/blog\//, "")),
  ].map(linkKey)
  const origins = [
    previewTarget.blogOrigin,
    productionTarget.blogOrigin,
    productionTarget.adminOrigin,
    productionTarget.legacyAdminOrigin,
    pagesOrigin,
  ]
  const ownedSlug = posix.basename(path, ".md")
  const ownedPhysical = linkKey(posix.join(posix.dirname(path), "media", ownedSlug)) + "/"
  const originalRoute = publicNoteUrl(state.registry, path)
  const ownedMounted = [route, originalRoute].map(
    (address) =>
      linkKey(new URL("./media/" + encodeURIComponent(ownedSlug), origins[1] + address).pathname) +
      "/",
  )
  const strict = protectedPaths.length > 0
  const targets = new Set(
    [...protectedPaths, ...protectedRoutes].flatMap(conservativeKeys),
  )
  const candidates = strict
    ? [...state.entries.values()].filter((entry) => {
        const source = sourceForFile(state.registry, entry.path)
        return entry.path.endsWith(".md") && source?.enabled && source.publish
      })
    : listEditablePaths(state.entries)
  for (const other of candidates) {
    if (other.path === path) continue
    if (!isRegularFile(other))
      throw new CmsError(409, "참조를 확인할 수 없는 문서가 있습니다. " + other.path)
    const { content, data } = await readNote(store, other, { includeDrafts: true })
    const base = new URL(publicNoteUrl(state.registry, other.path, data), origins[1])
    const links = incomingLinkTargets(content)
    if (strict && Array.isArray(data.references)) {
      links.push(...data.references.filter((value) => typeof value === "string"))
    }
    for (const link of links) {
      const plain = link.split(/[?#]/, 1)[0]
      const reference = linkKey(plain)
      const isLocalPath = !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)
      const relativePaths = isLocalPath
        ? [
            linkKey(posix.join(posix.dirname(other.path), plain)),
            linkKey(posix.join("content", plain)),
          ]
        : []
      const resolved = URL.canParse(link, base) ? new URL(link, base) : null
      const localRoute =
        resolved && origins.includes(resolved.origin) ? linkKey(resolved.pathname) : null
      if (strict && (isLocalPath || localRoute)) {
        const variants = [
          ...(isLocalPath ? [plain, ...relativePaths] : []),
          ...(localRoute ? [localRoute] : []),
        ]
        if (variants.flatMap(conservativeKeys).some((key) => targets.has(key))) {
          report({ kind: "reference", path: other.path, link })
          continue
        }
      }
      if (
        relativePaths.some((candidate) => candidate.startsWith(ownedPhysical)) ||
        (localRoute && ownedMounted.some((prefix) => localRoute.startsWith(prefix)))
      ) {
        report({ kind: "media", path: other.path, link })
      }
      if ((isLocalPath && fileKeys.includes(reference)) || relativePaths.includes(linkKey(path))) {
        report({ kind: "note", path: other.path, link })
      }
      if (localRoute && knownRoutes.includes(localRoute)) {
        report({ kind: "note", path: other.path, link })
      }
    }
  }
}

async function noIncomingLinks(store, state, path, route, aliases) {
  await inspectIncomingLinks(store, state, path, route, aliases, (conflict) => {
    const subject = conflict.kind === "media" ? "이 글의 첨부를" : "이 글을"
    throw new CmsError(
      409,
      "다른 문서에서 " + subject + " 참조하고 있어 삭제할 수 없습니다. " + conflict.path,
    )
  })
}

export async function changeDocument(api, input, target, operation) {
  if (!["move", "delete"].includes(operation))
    throw new CmsError(400, "문서 관리 작업을 선택하세요.")
  const documents =
    operation === "move" && input.documents
      ? input.documents
      : [{ path: input.path, revision: input.revision }]
  if (
    !Array.isArray(documents) ||
    !documents.length ||
    documents.length > 25 ||
    !documents.every((item) => item && validNote(item.path)) ||
    new Set(documents.map((item) => item.path)).size !== documents.length
  )
    throw new CmsError(400, "관리할 Markdown 글을 서로 다른 경로로 최대 25개 선택하세요.")
  const store = createGitContentStore(api, target)
  await store.ensureWritable()
  const state = await readRegistry(store)
  requireRevision(state, input)
  let category
  if (operation === "move") {
    category = state.registry.categories.find(
      (row) => row.id === input.categoryId && isCategoryVisible(state.registry, row),
    )
    if (!category) throw new CmsError(400, "활성 카테고리를 선택하세요.")
    requireWritableSource(state.registry, category.path + "/document.md")
  }
  const changes = []
  for (const { path, revision } of documents) {
    if (path.endsWith("/index.md") || path === "content/about.md")
      throw new CmsError(409, "홈, 소개 및 카테고리 인덱스는 이 작업에서 변경할 수 없습니다.")
    requireWritableSource(state.registry, path)
    assertTreeParents(path, state.entries)
    const note = await readNote(store, state.entries.get(path))
    if (note.revision !== safeSha(revision))
      throw new CmsError(409, "글이 바뀌었습니다. 다시 연 뒤 확인하세요.")
    const route = publicNoteUrl(state.registry, path, note.data)
    const before = categoryForFile(state.registry, path, note.data.categoryId)?.id ?? null
    let raw
    if (category) {
      const data = {
        ...note.data,
        contentId: note.data.contentId ?? legacyDocumentId(path),
        categoryId: category.id,
      }
      if (publicNoteUrl(state.registry, path, data) !== route)
        throw new CmsError(409, "기존 공개 URL을 유지할 수 없는 이동입니다.")
      try {
        validateMetadata(data)
      } catch (error) {
        throw metadataValidationError(error, path, 422)
      }
      raw = prepareNoteFile(data, note.content, path)
    } else {
      await noIncomingLinks(
        store,
        state,
        path,
        route,
        publicNoteAliases(state.registry, path, note.data),
      )
    }
    changes.push({ path, route, before, after: category?.id ?? null, raw })
  }
  const plan = { action: operation, documents: changes.map(({ raw, ...display }) => display) }
  const preview = confirmPlan(state, input, plan)
  if (preview) return preview
  const files = []
  for (const { path, raw } of changes) {
    const revision = raw ? await store.createBlob(Buffer.from(raw).toString("base64")) : null
    files.push(file(path, revision))
  }
  const saved = await store.commit(
    state,
    files,
    (operation === "move" ? "Reclassify " : "Remove ") +
      (files.length === 1 ? files[0].path : files.length + " documents"),
  )
  return { ...saved, revision: files[0].sha, plan }
}
