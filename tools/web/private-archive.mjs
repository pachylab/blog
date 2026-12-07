import { createHash } from "node:crypto"
import { CmsError, safeSha } from "./cms-error.mjs"
import { visit } from "unist-util-visit"
import { readContentMarkdown } from "../content/frontmatter.mjs"
import { parser } from "./markdown.mjs"
import { validNote } from "./content.mjs"
import { assertTreeParents, isRegularFile } from "./git-content-store.mjs"

const namespace = "public-archives"
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")
const gitHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
const isTree = (entry) => entry?.type === "tree" && entry.mode === "040000"

function invalid() {
  throw new CmsError(422, "공개 원문 백업의 경로 또는 무결성을 확인하세요.")
}

function identity(source) {
  if (
    !validNote(source.path) ||
    /\/(?:_?index)\.md$/i.test(source.path) ||
    source.path === "content/about.md"
  )
    invalid()
  return {
    path: source.path,
    revision: safeSha(source.revision),
    base: safeSha(source.base),
  }
}

function rootFor(source) {
  return namespace + "/" + digest(JSON.stringify(identity(source)))
}

function ownedPrefix(path) {
  const stem = path.slice(path.lastIndexOf("/") + 1, -3)
  return path.slice(0, path.lastIndexOf("/") + 1) + "media/" + stem + "/"
}

function validAsset(path, prefix) {
  return (
    typeof path === "string" &&
    path.startsWith(prefix) &&
    path.length <= 500 &&
    path
      .slice(prefix.length)
      .split("/")
      .every(
        (part) => part && part !== "." && part !== ".." && !/[\\\u0000-\u001f\u007f]/.test(part),
      )
  )
}

// Archive the exact public Markdown blob, including frontmatter and line endings.
// Never reconstruct original bytes from the CMS editor. Preserve all owned media,
// even files not referenced by the current document, before proposing any deletion.
export async function capturePublicArchive(store, state, path, revision) {
  const source = identity({ path, revision, base: state.head })
  const note = state.entries.get(path)
  if (!isRegularFile(note) || note.sha !== source.revision) {
    throw new CmsError(409, "공개 원문이 변경되었습니다. 다시 열어 주세요.")
  }
  const prefix = ownedPrefix(path)
  const media = [...state.entries.values()].filter(
    (entry) => entry.path.startsWith(prefix) && !isTree(entry),
  )
  if (media.length > 200) throw new CmsError(413, "원본 첨부파일 수가 너무 많습니다.")
  const root = state.entries.get(prefix.slice(0, -1))
  if (root && !isTree(root)) invalid()
  const files = []
  let total = 0
  for (const entry of [note, ...media.sort((a, b) => a.path.localeCompare(b.path))]) {
    if (
      !isRegularFile(entry) ||
      (entry !== note && !validAsset(entry.path, prefix)) ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0 ||
      entry.size > (entry === note ? 250_000 : 10_000_000)
    )
      invalid()
    assertTreeParents(entry.path, state.entries)
    total += entry.size
    if (total > 25_000_000) throw new CmsError(413, "원본 백업 용량을 초과했습니다.")
    const { bytes } = await store.readBlobBytes(entry)
    if (!Buffer.isBuffer(bytes) || bytes.length !== entry.size || gitHash(bytes) !== entry.sha)
      invalid()
    files.push({
      path: entry.path,
      bytes,
      sha: entry.sha,
      sha256: digest(bytes),
      size: bytes.length,
    })
  }
  return { source, files }
}

function archiveFiles(archive) {
  const source = identity(archive.source)
  const root = rootFor(source)
  const prefix = ownedPrefix(source.path)
  if (!Array.isArray(archive.files) || !archive.files.length || archive.files.length > 201)
    invalid()
  const paths = new Set()
  let total = 0
  const manifest = []
  const intended = new Map()
  for (const file of archive.files) {
    const note = file.path === source.path
    if (
      paths.has(file.path) ||
      (!note && !validAsset(file.path, prefix)) ||
      !Buffer.isBuffer(file.bytes) ||
      file.bytes.length !== file.size ||
      file.size > (note ? 250_000 : 10_000_000) ||
      file.sha !== gitHash(file.bytes) ||
      file.sha256 !== digest(file.bytes) ||
      (note && file.sha !== source.revision)
    )
      invalid()
    paths.add(file.path)
    total += file.size
    if (total > 25_000_000) invalid()
    const relative = note ? "original.md" : "media/" + file.path.slice(prefix.length)
    intended.set(root + "/" + relative, file.bytes)
    manifest.push({
      path: file.path,
      archivePath: relative,
      sha: file.sha,
      sha256: file.sha256,
      size: file.size,
    })
  }
  if (!paths.has(source.path)) invalid()
  manifest.sort((a, b) => a.path.localeCompare(b.path))
  intended.set(
    root + "/manifest.json",
    Buffer.from(JSON.stringify({ schema: 1, source, files: manifest }, null, 2) + "\n"),
  )
  return { root, intended }
}

async function verify(store, state, root, intended) {
  if (!isTree(state.entries.get(root))) invalid()
  const actual = [...state.entries.values()].filter(
    (entry) => entry.path.startsWith(root + "/") && !isTree(entry),
  )
  if (actual.length !== intended.size) invalid()
  for (const [path, expected] of intended) {
    assertTreeParents(path, state.entries)
    const entry = state.entries.get(path)
    if (!isRegularFile(entry) || entry.sha !== gitHash(expected) || entry.size !== expected.length)
      invalid()
    const { bytes } = await store.readBlobBytes(entry)
    if (!Buffer.isBuffer(bytes) || !bytes.equals(expected)) invalid()
  }
  return {
    archiveId: root.split("/").at(-1),
    archiveRevision: safeSha(state.entries.get(root).sha),
  }
}

// The caller must supply the independently authenticated private Git store.
// Archives are immutable and repeatable for the same public snapshot. A retry
// validates existing bytes, never overwrites an archive or silently replaces it.
export async function savePublicArchive(store, archive) {
  const { root, intended } = archiveFiles(archive)
  const state = await store.snapshot()
  if (state.entries.has(root)) return verify(store, state, root, intended)
  if ([...state.entries.keys()].some((path) => path.startsWith(root + "/"))) invalid()
  const files = []
  for (const [path, bytes] of intended) {
    assertTreeParents(path, state.entries)
    if (state.entries.has(path)) invalid()
    const sha = await store.createBlob(bytes.toString("base64"))
    if (sha !== gitHash(bytes)) invalid()
    files.push({ path, mode: "100644", type: "blob", sha })
  }
  await store.commit(state, files, "Archive public document")
  return verify(store, await store.snapshot(), root, intended)
}

export async function verifyPublicArchive(store, archive, receipt) {
  const { root, intended } = archiveFiles(archive)
  const actual = await verify(store, await store.snapshot(), root, intended)
  if (
    actual.archiveId !== receipt?.archiveId ||
    actual.archiveRevision !== receipt?.archiveRevision
  )
    invalid()
  return actual
}

const imageFile = /\.(png|jpe?g|gif|webp)$/i

// Convert the archived public Markdown into an editable private draft. Image
// references are rewritten by AST source offsets, never by broad string replace.
export function archivedNoteToPrivateDraft(archive, privateId, now = Date.now()) {
  const source = identity(archive.source)
  if (
    typeof privateId !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(privateId) ||
    !Number.isSafeInteger(now)
  )
    invalid()
  const original = archive.files.find((file) => file.path === source.path)
  if (!original || original.sha !== source.revision || gitHash(original.bytes) !== original.sha)
    invalid()
  const { data, content: body } = readContentMarkdown(original.bytes)
  const prefix = ownedPrefix(source.path)
  const media = archive.files.filter((file) => file.path !== source.path)
  const mapping = new Map()
  const images = []
  for (const file of media) {
    if (!validAsset(file.path, prefix) || !imageFile.test(file.path)) invalid()
    const bytes = file.bytes
    const ext = file.path.split(".").at(-1).toLowerCase().replace("jpeg", "jpg")
    const sha256 = digest(bytes)
    const name = sha256.slice(0, 32) + "." + ext
    const relative = "./media/" + name
    if (mapping.has(file.path) || images.some((image) => image.name === name)) invalid()
    mapping.set(file.path, relative)
    images.push({ name, relative, bytes: bytes.toString("base64") })
  }
  const tree = parser.parse(body)
  const edits = []
  visit(tree, (node) => {
    if (node.type !== "image" && node.type !== "definition") return
    if (typeof node.url !== "string") return
    let decoded
    try {
      decoded = decodeURIComponent(node.url.split(/[?#]/, 1)[0])
    } catch {
      invalid()
    }
    if (!decoded.includes("/media/")) return
    const absolute = decoded.startsWith("/")
      ? decoded.replace(/^\//, "")
      : (source.path.slice(0, source.path.lastIndexOf("/") + 1) + decoded).replace(/^\.\//, "")
    const asset = mapping.get(absolute)
    if (!asset || !Number.isInteger(node.position?.start?.offset)) invalid()
    const sourceText = body.slice(node.position.start.offset, node.position.end.offset)
    const offset = sourceText.indexOf(node.url)
    if (offset < 0 || sourceText.indexOf(node.url, offset + node.url.length) !== -1) invalid()
    edits.push({ start: node.position.start.offset + offset, end: node.position.start.offset + offset + node.url.length, url: asset })
  })
  const markdown = body
  let converted = markdown
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    converted = converted.slice(0, edit.start) + edit.url + converted.slice(edit.end)
  }
  const reserved = new Set(["title", "tags", "draft", "category", "subcategory", "slug", "visibility"])
  const metadata = Object.fromEntries(Object.entries(data).filter(([key]) => !reserved.has(key)))
  return {
    privateId,
    visibility: "private",
    title: data.title,
    category: "",
    subcategory: "",
    slug: "",
    tags: Array.isArray(data.tags) ? data.tags : [],
    metadata,
    markdown: converted,
    images: images.map((image) => image.bytes),
    privateRevision: null,
    archivedFrom: source,
    archivedAt: now,
  }
}
