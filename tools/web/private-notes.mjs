import { CmsError, ContentValidationError, safeSha } from "./cms-error.mjs"
import { images, notePath, validNote } from "./content.mjs"
import { assertTreeParents, createGitContentStore, isRegularFile } from "./git-content-store.mjs"
import { readRegistry } from "./registry-state.mjs"
import { gitRoot, productionTarget } from "./targets.mjs"

export const draftBranch = "cms/private-notes"
const target = Object.freeze({ mode: "draft", branch: draftBranch })
const directory = "private-notes"
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const imageName = /^[a-f0-9]{32}\.(?:png|jpg|gif|webp)$/
const maxBody = 250_000
const maxMeta = 24_000

function draftPath(id) {
  if (typeof id !== "string" || !idPattern.test(id))
    throw new ContentValidationError(400, "초안 ID가 올바르지 않습니다.")
  return directory + "/" + id
}

async function snapshot(api) {
  const store = createGitContentStore(api, target)
  const record = await store.snapshot()
  if (
    record.entries.get(directory)?.type !== "tree" ||
    [...record.entries.keys()].some(
      (path) => path !== directory && !path.startsWith(directory + "/"),
    )
  ) {
    throw new CmsError(503, "미발행 전용 브랜치의 구조를 확인하세요.")
  }
  return { store, ...record }
}

function draftVersion(state, root, expected) {
  const entry = state.entries.get(root)
  if (entry && entry.type !== "tree")
    throw new CmsError(409, "초안 저장 경로가 다른 파일과 충돌합니다.")
  const actual = entry?.sha ?? null
  if (actual !== (expected == null ? null : safeSha(expected))) {
    throw new CmsError(409, "다른 기기에서 초안을 변경했습니다. 현재 내용을 보관하고 다시 여세요.")
  }
  return actual
}

async function readMetadata(state, root) {
  const entry = state.entries.get(root + "/meta.json")
  if (!isRegularFile(entry) || entry.size > maxMeta)
    throw new CmsError(422, "초안 메타데이터를 확인할 수 없습니다.")
  try {
    const { text } = await state.store.readBlob(entry)
    const meta = JSON.parse(text)
    if (
      meta.schema !== 1 ||
      meta.id !== root.split("/").at(-1) ||
      typeof meta.title !== "string" ||
      typeof meta.slug !== "string" ||
      typeof meta.updated !== "number" ||
      !Array.isArray(meta.assets) ||
      meta.assets.length > 12 ||
      !meta.assets.every((asset) => imageName.test(asset.name) && Number.isSafeInteger(asset.size))
    ) {
      throw new Error("Invalid draft metadata")
    }
    return meta
  } catch {
    throw new CmsError(422, "초안 메타데이터의 형식이 올바르지 않습니다.")
  }
}

function summary(meta, entry) {
  return {
    id: meta.id,
    revision: safeSha(entry.sha),
    updated: meta.updated,
    data: { title: meta.title, category: meta.category, slug: meta.slug },
  }
}

export async function listPrivateNotes(api) {
  const state = await snapshot(api)
  const roots = [...state.entries.values()].filter(
    (entry) =>
      entry.type === "tree" &&
      entry.path.startsWith(directory + "/") &&
      idPattern.test(entry.path.slice(directory.length + 1)),
  )
  const results = []
  for (let index = 0; index < roots.length; index += 8) {
    const rows = await Promise.all(
      roots.slice(index, index + 8).map(async (entry) => {
        const meta = await readMetadata(state, entry.path)
        return summary(meta, entry)
      }),
    )
    results.push(...rows)
  }
  return results.sort((a, b) => b.updated - a.updated)
}

export async function openPrivateNote(api, id) {
  const root = draftPath(id)
  const state = await snapshot(api)
  const entry = state.entries.get(root)
  if (entry?.type !== "tree") throw new CmsError(404, "미발행 글을 찾을 수 없습니다.")
  const meta = await readMetadata(state, root)
  const markdownEntry = state.entries.get(root + "/note.md")
  if (!isRegularFile(markdownEntry) || markdownEntry.size > maxBody)
    throw new CmsError(422, "초안 본문을 확인할 수 없습니다.")
  const { text: markdown } = await state.store.readBlob(markdownEntry)
  const path = meta.path ?? "content/" + meta.slug + ".md"
  if (!validNote(path)) throw new CmsError(422, "초안의 공개 후보 경로가 올바르지 않습니다.")
  const post = path.split("/").at(-1).slice(0, -3)
  const attachments = []
  let total = 0
  for (const asset of meta.assets) {
    const file = state.entries.get(root + "/media/" + post + "/" + asset.name)
    if (!isRegularFile(file) || file.size !== asset.size || file.size > 2_000_000)
      throw new CmsError(422, "초안의 첨부 이미지를 확인할 수 없습니다.")
    total += file.size
    if (total > 2_900_000) throw new CmsError(422, "초안의 첨부 용량을 초과했습니다.")
    const { bytes } = await state.store.readBlobBytes(file)
    const [checked] = images({ images: [bytes.toString("base64")] }, path)
    if (checked.size !== asset.size || !checked.path.endsWith("/" + asset.name))
      throw new CmsError(422, "초안의 첨부 이미지가 변경되었습니다.")
    attachments.push({ bytes: checked.bytes, relative: checked.relative, size: checked.size })
  }
  const { schema, id: privateId, assets, updated, ...data } = meta
  return {
    ...data,
    visibility: "private",
    privateId,
    privateRevision: safeSha(entry.sha),
    markdown,
    attachments,
  }
}

export async function savePrivateNote(api, input, now = Date.now()) {
  const root = draftPath(input.privateId)
  if (
    input.visibility !== "private" ||
    input.acknowledgePublicGitHub !== true ||
    typeof input.title !== "string" ||
    !input.title.trim() ||
    input.title.length > 160 ||
    typeof input.markdown !== "string" ||
    Buffer.byteLength(input.markdown) > maxBody ||
    !Array.isArray(input.tags) ||
    input.tags.length > 20 ||
    input.tags.some((tag) => typeof tag !== "string" || tag.length > 48) ||
    (input.path != null && (!validNote(input.path) || !input.revision))
  ) {
    throw new ContentValidationError(
      400,
      "미발행 글의 제목, 본문, 태그 및 공개 저장 안내를 확인하세요.",
    )
  }
  const state = await snapshot(api)
  draftVersion(state, root, input.privateRevision)
  const { registry } = await readRegistry(createGitContentStore(api, productionTarget))
  const path = notePath(input, registry)
  const assets = images(input, path)
  const post = path.split("/").at(-1).slice(0, -3)
  const metadata = {}
  const keys = [
    "description",
    "type",
    "status",
    "created",
    "published",
    "series",
    "listing",
    "aliases",
    "order",
    "seriesOrder",
    "references",
  ]
  for (const key of keys) {
    if (Object.hasOwn(input.metadata ?? {}, key)) metadata[key] = input.metadata[key]
  }
  const meta = {
    schema: 1,
    id: input.privateId,
    updated: now,
    title: input.title,
    category: input.category,
    subcategory: input.subcategory ?? "",
    slug: post,
    path: input.path ?? null,
    revision: input.path ? safeSha(input.revision) : null,
    tags: input.tags,
    metadata,
    assets: assets.map((asset) => ({
      name: asset.path.split("/").at(-1),
      size: asset.size,
    })),
  }
  const metadataText = JSON.stringify(meta, null, 2) + "\n"
  if (Buffer.byteLength(metadataText) > maxMeta)
    throw new ContentValidationError(400, "초안 메타데이터 용량을 초과했습니다.")
  const files = []
  async function add(path, bytes) {
    assertTreeParents(path, state.entries)
    const existing = state.entries.get(path)
    if (existing && !isRegularFile(existing))
      throw new CmsError(409, "초안 저장 파일과 다른 항목이 충돌합니다.")
    const sha = await state.store.createBlob(bytes)
    files.push({ path, mode: "100644", type: "blob", sha })
  }
  await add(root + "/note.md", Buffer.from(input.markdown).toString("base64"))
  await add(root + "/meta.json", Buffer.from(metadataText).toString("base64"))
  for (const asset of assets) {
    await add(root + "/media/" + post + "/" + asset.path.split("/").at(-1), asset.bytes)
  }
  const keep = new Set(files.map((file) => file.path))
  for (const entry of state.entries.values()) {
    if (entry.path.startsWith(root + "/") && entry.type !== "tree" && !keep.has(entry.path)) {
      if (!isRegularFile(entry)) throw new CmsError(409, "초안에 일반 파일이 아닌 항목이 있습니다.")
      files.push({ path: entry.path, mode: "100644", type: "blob", sha: null })
    }
  }
  const saved = await state.store.commit(state, files, "Save unpublished note " + input.privateId)
  const commit = await api(gitRoot + "/git/commits/" + safeSha(saved.sha))
  const result = await api(gitRoot + "/git/trees/" + safeSha(commit.tree?.sha) + "?recursive=1")
  const entry = result.tree?.find((item) => item.path === root && item.type === "tree")
  if (result.truncated || !entry) throw new CmsError(502, "저장한 초안 버전을 다시 확인하세요.")
  return { ...summary(meta, entry), sha: saved.sha }
}

export async function deletePrivateNote(api, input) {
  const root = draftPath(input.privateId)
  const state = await snapshot(api)
  if (!draftVersion(state, root, input.privateRevision))
    throw new CmsError(404, "미발행 글을 찾을 수 없습니다.")
  const files = [...state.entries.values()]
    .filter((entry) => entry.path.startsWith(root + "/") && entry.type !== "tree")
    .map((entry) => {
      if (!isRegularFile(entry)) throw new CmsError(409, "초안에 일반 파일이 아닌 항목이 있습니다.")
      return { path: entry.path, mode: "100644", type: "blob", sha: null }
    })
  if (!files.length) throw new CmsError(404, "삭제할 초안 파일을 찾을 수 없습니다.")
  return state.store.commit(state, files, "Remove unpublished note " + input.privateId)
}
