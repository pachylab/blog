import { createHash } from "node:crypto"
import { checkAttachment, detectImageExtension } from "../content/attachments.mjs"
import { CmsError, ContentValidationError, safeSha } from "./cms-error.mjs"
import { assertTreeParents, isRegularFile } from "./git-content-store.mjs"

const directory = "private-notes"
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const assetName = /^[a-f0-9]{32}\.(?:png|jpg|gif|webp)$/
const hashPattern = /^[a-f0-9]{64}$/
const maxBody = 250_000
const maxMeta = 24_000
const maxImage = 2_000_000
const maxAssets = 2_900_000
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")
const gitHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")

function invalid() {
  throw new ContentValidationError(400, "비공개 초안의 입력을 확인하세요.")
}

function corrupt() {
  throw new CmsError(422, "비공개 초안의 저장 형식 또는 무결성을 확인하세요.")
}

function rootFor(id) {
  if (typeof id !== "string" || !idPattern.test(id)) invalid()
  return directory + "/" + id
}

function hint(value, limit) {
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u001f]/.test(value))
    invalid()
  return value
}

function fields(input) {
  const title = hint(input.title, 160)
  if (!title.trim() || !Array.isArray(input.tags) || input.tags.length > 20) invalid()
  const metadata = input.metadata ?? {}
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) invalid()
  return {
    title,
    category: hint(input.category ?? "", 120),
    subcategory: hint(input.subcategory ?? "", 160),
    slug: hint(input.slug ?? "", 80),
    tags: input.tags.map((tag) => hint(tag, 48)),
    metadata,
  }
}

function exactText(value, limit) {
  if (typeof value !== "string" || Buffer.byteLength(value) > limit) invalid()
  const bytes = Buffer.from(value)
  if (bytes.toString("utf8") !== value) invalid()
  return bytes
}

function image(value) {
  if (typeof value !== "string" || value.length > Math.ceil(maxImage / 3) * 4) invalid()
  const bytes = Buffer.from(value, "base64")
  if (!bytes.length || bytes.length > maxImage || bytes.toString("base64") !== value) invalid()
  let ext
  try {
    ext = detectImageExtension(bytes)
    checkAttachment("image." + ext, bytes)
  } catch {
    invalid()
  }
  const sha256 = digest(bytes)
  return {
    name: sha256.slice(0, 32) + "." + ext,
    size: bytes.length,
    sha256,
    bytes,
  }
}

function assetsFrom(input) {
  if (!Array.isArray(input.images) || input.images.length > 12) invalid()
  const assets = new Map()
  let total = 0
  for (const value of input.images) {
    const asset = image(value)
    const prior = assets.get(asset.name)
    if (prior && prior.sha256 !== asset.sha256) invalid()
    if (prior) continue
    total += asset.size
    if (total > maxAssets) invalid()
    assets.set(asset.name, asset)
  }
  return [...assets.values()]
}

function isTree(entry) {
  return entry?.type === "tree" && entry.mode === "040000"
}

function version(state, root, expected) {
  const entry = state.entries.get(root)
  if (entry && !isTree(entry)) corrupt()
  const actual = entry ? safeSha(entry.sha) : null
  if (actual !== (expected == null ? null : safeSha(expected))) {
    throw new CmsError(409, "비공개 글이 변경되었습니다. 다시 열어 주세요.")
  }
  return actual
}

function noteEntries(state, root) {
  const paths = []
  for (const entry of state.entries.values()) {
    if (!entry.path.startsWith(root + "/")) continue
    const path = entry.path.slice(root.length + 1)
    if (path === "media" && isTree(entry)) continue
    const valid =
      path === "note.md" ||
      path === "meta.json" ||
      (path.startsWith("media/") && assetName.test(path.slice(6)))
    if (!valid || !isRegularFile(entry)) corrupt()
    paths.push(entry.path)
  }
  return paths
}

async function checkedBytes(store, entry, limit) {
  if (!isRegularFile(entry) || !Number.isSafeInteger(entry.size) || entry.size > limit)
    corrupt()
  const { bytes } = await store.readBlobBytes(entry)
  if (bytes.length !== entry.size || gitHash(bytes) !== entry.sha) corrupt()
  return bytes
}

async function metadataFor(store, state, root) {
  const bytes = await checkedBytes(store, state.entries.get(root + "/meta.json"), maxMeta)
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    const meta = JSON.parse(text)
    fields(meta)
    if (
      meta.schema !== 2 ||
      meta.id !== root.split("/").at(-1) ||
      !Number.isSafeInteger(meta.updated) ||
      !hashPattern.test(meta.bodyHash) ||
      !Array.isArray(meta.assets) ||
      meta.assets.length > 12 ||
      new Set(meta.assets.map((asset) => asset.name)).size !== meta.assets.length ||
      !meta.assets.every(
        (asset) =>
          typeof asset.name === "string" &&
          assetName.test(asset.name) &&
          hashPattern.test(asset.sha256) &&
          asset.name.startsWith(asset.sha256.slice(0, 32)) &&
          Number.isSafeInteger(asset.size) &&
          asset.size > 0 &&
          asset.size <= maxImage,
      ) ||
      meta.assets.reduce((sum, asset) => sum + asset.size, 0) > maxAssets
    )
      corrupt()
    return meta
  } catch {
    corrupt()
  }
}

function summary(meta, revision) {
  return {
    id: meta.id,
    revision,
    updated: meta.updated,
    data: {
      title: meta.title,
      category: meta.category,
      subcategory: meta.subcategory,
      slug: meta.slug,
    },
  }
}

// Only a verified private store may be supplied by the server-side composition root.
// There is intentionally no public API, route registry or publication logic here.
export function privateDraftService(store) {
  async function snapshot() {
    const state = await store.snapshot()
    const namespace = state.entries.get(directory)
    if (namespace && !isTree(namespace)) corrupt()
    for (const entry of state.entries.values()) {
      if (!entry.path.startsWith(directory + "/")) continue
      const id = entry.path.slice(directory.length + 1).split("/")[0]
      if (!namespace || !idPattern.test(id) || !isTree(state.entries.get(rootFor(id)))) corrupt()
    }
    return state
  }

  async function read(state, id) {
    const root = rootFor(id)
    const entry = state.entries.get(root)
    if (!entry) throw new CmsError(404, "비공개 글을 찾을 수 없습니다.")
    if (!isTree(entry)) corrupt()
    const paths = noteEntries(state, root)
    const meta = await metadataFor(store, state, root)
    const body = await checkedBytes(store, state.entries.get(root + "/note.md"), maxBody)
    if (digest(body) !== meta.bodyHash || paths.length !== meta.assets.length + 2) corrupt()
    const attachments = []
    for (const asset of meta.assets) {
      const file = state.entries.get(root + "/media/" + asset.name)
      const bytes = await checkedBytes(store, file, maxImage)
      if (bytes.length !== asset.size || digest(bytes) !== asset.sha256) corrupt()
      const encoded = bytes.toString("base64")
      if (image(encoded).name !== asset.name) corrupt()
      attachments.push({
        relative: "./media/" + asset.name,
        bytes: encoded,
        size: asset.size,
      })
    }
    const markdown = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body)
    return {
      ...fields(meta),
      privateId: id,
      privateRevision: safeSha(entry.sha),
      visibility: "private",
      markdown,
      attachments,
    }
  }

  async function list() {
    const state = await snapshot()
    const roots = [...state.entries.values()].filter(
      (entry) =>
        isTree(entry) &&
        entry.path.startsWith(directory + "/") &&
        idPattern.test(entry.path.slice(directory.length + 1)),
    )
    const rows = []
    for (const entry of roots) {
      rows.push(summary(await metadataFor(store, state, entry.path), safeSha(entry.sha)))
    }
    return rows.sort((a, b) => b.updated - a.updated)
  }

  async function open(id) {
    return read(await snapshot(), id)
  }

  async function save(input, now = Date.now()) {
    if (input.visibility !== "private" || input.path != null || input.revision != null) invalid()
    const root = rootFor(input.privateId)
    const body = exactText(input.markdown, maxBody)
    const assets = assetsFrom(input)
    const meta = {
      schema: 2,
      id: input.privateId,
      updated: now,
      ...fields(input),
      bodyHash: digest(body),
      assets: assets.map(({ name, size, sha256 }) => ({ name, size, sha256 })),
    }
    if (!Number.isSafeInteger(now)) invalid()
    const metadata = exactText(JSON.stringify(meta, null, 2) + "\n", maxMeta)
    const state = await snapshot()
    const previous = version(state, root, input.privateRevision)
    const oldPaths = previous ? noteEntries(state, root) : []
    if (previous) await read(state, input.privateId)
    const intended = new Map([
      [root + "/note.md", body],
      [root + "/meta.json", metadata],
      ...assets.map((asset) => [root + "/media/" + asset.name, asset.bytes]),
    ])
    const files = []
    for (const [path, bytes] of intended) {
      assertTreeParents(path, state.entries)
      if (state.entries.has(path) && !isRegularFile(state.entries.get(path))) corrupt()
      const sha = await store.createBlob(bytes.toString("base64"))
      if (sha !== gitHash(bytes)) throw new CmsError(502, "비공개 파일 저장을 확인할 수 없습니다.")
      files.push({ path, mode: "100644", type: "blob", sha })
    }
    for (const path of oldPaths) {
      if (!intended.has(path)) files.push({ path, mode: "100644", type: "blob", sha: null })
    }
    const saved = await store.commit(state, files, "Save private draft")
    const after = await snapshot()
    const savedDraft = await read(after, input.privateId)
    if (
      files.some((file) =>
        file.sha ? after.entries.get(file.path)?.sha !== file.sha : after.entries.has(file.path),
      )
    )
      throw new CmsError(409, "저장 결과가 변경되었습니다. 글을 다시 열어 주세요.")
    return { ...summary(meta, savedDraft.privateRevision), sha: safeSha(saved.sha) }
  }

  async function remove(input) {
    const root = rootFor(input.privateId)
    const state = await snapshot()
    if (!version(state, root, input.privateRevision))
      throw new CmsError(404, "비공개 글을 찾을 수 없습니다.")
    await read(state, input.privateId)
    const files = noteEntries(state, root).map((path) => ({
      path,
      mode: "100644",
      type: "blob",
      sha: null,
    }))
    return store.commit(state, files, "Remove private draft")
  }

  return { list, open, save, remove }
}
