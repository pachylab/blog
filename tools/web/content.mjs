import { createHash } from "node:crypto"
import matter from "gray-matter"
import { dump, JSON_SCHEMA, load } from "js-yaml"
import { visit } from "unist-util-visit"
import { parser, renderMarkdown } from "./markdown.mjs"
import { formatContentMarkdown } from "../content-format.mjs"

import { CmsError, ContentValidationError, safeSha } from "./cms-error.mjs"
import { gitRoot as prefix, previewTarget } from "./targets.mjs"
import { requestReview } from "./review.mjs"

export { CmsError } from "./cms-error.mjs"
export { repositoryId } from "./targets.mjs"

export const maxInput = 4_200_000
const categories = new Set(["physical-ai", "wiki", "journal"])
const ignored = new Set(["private", "templates", "meta", "_drafts", "media"])
const component = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._-]*$/u
const slug = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/
const maxMarkdown = 250_000
const maxAssets = 2_900_000
const maxImage = 2_000_000
const parseOptions = { engines: { yaml: (source) => load(source, { schema: JSON_SCHEMA }) } }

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

function notePath(input) {
  if (input.path) {
    if (!validNote(input.path))
      throw new ContentValidationError(400, "편집 가능한 Markdown 경로를 선택하세요.")
    return input.path
  }
  if (
    !categories.has(input.category) ||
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
  return ["content", input.category, ...folders, input.slug + ".md"].join("/")
}

function markdownBody(value, publishing = false) {
  if (typeof value !== "string" || Buffer.byteLength(value) > maxMarkdown) {
    throw new ContentValidationError(400, "Markdown은 250 KB까지 입력할 수 있습니다.")
  }
  if (publishing) {
    visit(parser.parse(value), (node) => {
      if (node.type === "html")
        throw new ContentValidationError(400, "게시글에는 HTML 대신 Markdown을 사용하세요.")
      if (typeof node.url === "string") {
        let protocol
        try {
          protocol = new URL(node.url, "https://pachylab.github.io/blog/").protocol
        } catch {
          // Invalid URLs use the same validation error as unsupported protocols.
        }
        if (!["http:", "https:", "mailto:"].includes(protocol)) {
          throw new ContentValidationError(
            400,
            "링크에는 상대 주소, HTTP(S) 또는 이메일 주소를 사용하세요.",
          )
        }
      }
    })
  }
  return value
}

function pngComplete(data) {
  if (
    data.length < 46 ||
    data.readUInt32BE(8) !== 13 ||
    data.toString("ascii", 12, 16) !== "IHDR"
  ) {
    return false
  }
  if (!data.readUInt32BE(16) || !data.readUInt32BE(20)) return false
  let pixels = false
  for (let offset = 8; offset + 12 <= data.length; ) {
    const length = data.readUInt32BE(offset)
    const end = offset + 12 + length
    if (end > data.length) return false
    const kind = data.toString("ascii", offset + 4, offset + 8)
    if (kind === "IDAT" && length > 0) pixels = true
    if (kind === "IEND") return length === 0 && end === data.length && pixels
    offset = end
  }
  return false
}

function imageType(data) {
  if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) && pngComplete(data)) {
    return ["png", "image/png"]
  }
  if (
    data.length > 8 &&
    data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) &&
    data.readUInt16BE(data.length - 2) === 0xffd9
  )
    return ["jpg", "image/jpeg"]
  if (
    data.length >= 14 &&
    ["GIF87a", "GIF89a"].includes(data.toString("ascii", 0, 6)) &&
    data.readUInt16LE(6) &&
    data.readUInt16LE(8) &&
    data.at(-1) === 0x3b
  )
    return ["gif", "image/gif"]
  if (
    data.length >= 20 &&
    data.toString("ascii", 0, 4) === "RIFF" &&
    data.readUInt32LE(4) + 8 === data.length &&
    data.toString("ascii", 8, 12) === "WEBP" &&
    ["VP8 ", "VP8L", "VP8X"].includes(data.toString("ascii", 12, 16))
  )
    return ["webp", "image/webp"]
  throw new ContentValidationError(400, "완전한 PNG, JPEG, GIF, WebP 이미지 파일을 선택하세요.")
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
  const [ext, mime] = imageType(data)
  const name = createHash("sha256").update(data).digest("hex").slice(0, 32) + "." + ext
  const [parent, post] = [file.slice(0, file.lastIndexOf("/")), file.split("/").at(-1).slice(0, -3)]
  const relative = "./media/" + encodeURIComponent(post) + "/" + name
  return { path: parent + "/media/" + post + "/" + name, relative, bytes, mime, size: data.length }
}

function images(input, file) {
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

export function attachment(input) {
  const result = image(input.bytes, notePath(input))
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

const fallbackTitle = (file) => {
  const parts = file.slice(0, -3).split("/")
  return parts.at(-1) === "index" ? parts.at(-2) : parts.at(-1)
}

async function snapshot(api, target) {
  const reference = await api(prefix + "/git/ref/heads/" + target.branch)
  const head = safeSha(reference.object?.sha)
  const commit = await api(prefix + "/git/commits/" + head)
  const tree = safeSha(commit.tree?.sha)
  const { tree: entries, truncated } = await api(prefix + "/git/trees/" + tree + "?recursive=1")
  if (truncated || !Array.isArray(entries))
    throw new CmsError(503, "저장소 목록 전체를 읽을 수 없습니다.")
  return { head, tree, entries: new Map(entries.map((entry) => [entry.path, entry])) }
}

function regular(entry) {
  return entry && entry.type === "blob" && entry.mode === "100644"
}

async function read(api, entry) {
  if (!regular(entry)) throw new CmsError(404, "Markdown 글을 찾을 수 없습니다.")
  if (entry.size > maxMarkdown)
    throw new CmsError(413, "온라인 편집기에서 열 수 있는 글 크기를 초과했습니다.")
  const sha = safeSha(entry.sha)
  const blob = await api(prefix + "/git/blobs/" + sha)
  if (blob.encoding !== "base64") throw new CmsError(422, "Markdown 형식을 읽을 수 없습니다.")
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(blob.content, "base64"))
  const data = matter(raw, parseOptions)
  if (data.data.draft === true)
    throw new CmsError(404, "공개 준비 중인 Markdown 글을 찾을 수 없습니다.")
  return { ...data, revision: sha }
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
  const { entries } = await snapshot(api, target)
  const files = [...entries.values()]
    .filter((entry) => regular(entry) && validNote(entry.path) && entry.size <= maxMarkdown)
    .sort((a, b) => a.path.localeCompare(b.path))
  const notes = []
  for (let index = 0; index < files.length; index += 8) {
    const group = await Promise.all(
      files.slice(index, index + 8).map(async (entry) => {
        const path = entry.path
        const category = path.split("/").slice(1, -1).join("/")
        try {
          const { data, content } = await read(api, entry)
          const title = String(data.title ?? fallbackTitle(path))
          if (
            search &&
            ![title, path, content].some((value) => value.toLocaleLowerCase("ko").includes(search))
          )
            return null
          return { path, title, category, modified: noteDate(data) }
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
  const { entries } = await snapshot(api, target)
  const note = await read(api, entries.get(path))
  return {
    path,
    title: String(note.data.title ?? fallbackTitle(path)),
    tags: Array.isArray(note.data.tags) ? note.data.tags.map(String) : [],
    markdown: note.content,
    revision: note.revision,
  }
}

export async function preview(input, target = previewTarget) {
  const body = markdownBody(input.markdown)
  let path
  if (input.path || input.images?.length) {
    path = notePath(input)
  } else {
    try {
      path = notePath(input)
    } catch {
      // An unfinished title or slug can still be previewed.
      path =
        "content/" +
        (categories.has(input.category) ? input.category : "physical-ai") +
        "/preview.md"
    }
  }
  const attachments = new Map(images(input, path).map((item) => [item.relative, item]))
  return renderMarkdown(body, {
    base: postUrl(path),
    attachments,
    imageOrigin: target.mode === "production" ? target.blogOrigin : undefined,
  })
}

async function createBlob(api, content, encoding = "base64") {
  return safeSha((await api(prefix + "/git/blobs", "POST", { content, encoding })).sha)
}

function safeTreeParents(file, entries) {
  const pieces = file.split("/")
  for (let length = 1; length < pieces.length; length++) {
    const entry = entries.get(pieces.slice(0, length).join("/"))
    if (entry && entry.type !== "tree")
      throw new CmsError(409, "대상 경로에 일반 폴더가 아닌 항목이 있습니다.")
  }
}

export async function publish(api, input, now = Date.now(), target = previewTarget) {
  const path = notePath(input)
  const body = markdownBody(input.markdown, true)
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
  const references = new Set()
  visit(parser.parse(body), "image", (node) => {
    references.add(node.url)
  })
  const assets = images(input, path).filter((asset) => references.has(asset.relative))
  if (target.mode === "production") {
    const live = await api(prefix + "/branches/" + target.branch)
    if (live.protected !== true)
      throw new CmsError(403, "운영 브랜치의 보호 규칙을 먼저 적용하세요.")
  }
  const { head, tree, entries } = await snapshot(api, target)
  safeTreeParents(path, entries)
  const entry = entries.get(path)
  if (input.path && !entry) throw new CmsError(404, "편집할 기존 문서를 찾을 수 없습니다.")
  if (entry && !regular(entry))
    throw new CmsError(409, "기존 경로를 일반 Markdown 파일과 충돌 없이 저장할 수 없습니다.")
  const expectedRevision = input.revision == null ? null : safeSha(input.revision)
  if ((entry?.sha ?? null) !== expectedRevision) {
    throw new CmsError(
      409,
      "GitHub에 더 최신 글이 있습니다. 현재 내용을 보관한 뒤 최신 글을 다시 열어 주세요.",
    )
  }
  const previous = entry && (await read(api, entry))
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now)
  const data = {
    ...previous?.data,
    title: input.title.trim(),
    tags: [...new Set(input.tags.map((tag) => tag.trim()))],
    created: previous?.data.created ?? today,
    modified: today,
  }
  const raw = await formatContentMarkdown(
    "---\n" +
      dump(data, { schema: JSON_SCHEMA }) +
      "---\n" +
      (body.endsWith("\n") ? body : body + "\n"),
  )
  if (Buffer.byteLength(raw) > maxMarkdown) {
    throw new ContentValidationError(
      413,
      "제목과 태그를 포함한 Markdown 파일은 250 KB까지 저장할 수 있습니다.",
    )
  }
  const files = []
  for (const asset of assets) {
    safeTreeParents(asset.path, entries)
    const current = entries.get(asset.path)
    if (current && !regular(current)) throw new CmsError(409, "이미지 경로에 다른 항목이 있습니다.")
    const sha = await createBlob(api, asset.bytes)
    if (current && current.sha !== sha) throw new CmsError(409, "이미지 버전이 일치하지 않습니다.")
    if (!current) files.push({ path: asset.path, mode: "100644", type: "blob", sha })
  }
  const revision = await createBlob(api, Buffer.from(raw).toString("base64"))
  if (revision !== expectedRevision)
    files.push({ path, mode: "100644", type: "blob", sha: revision })
  if (files.length === 0)
    return { sha: head, revision, path, route: postUrl(path), unchanged: true }
  const newTree = safeSha(
    (await api(prefix + "/git/trees", "POST", { base_tree: tree, tree: files })).sha,
  )
  const change = {
    message: "Publish " + path.slice("content/".length),
    tree: newTree,
    parents: [head],
  }
  const record = { revision, path, route: postUrl(path), unchanged: false }
  if (target.mode === "production") {
    return { ...record, ...(await requestReview(api, target, change)) }
  }
  const commit = safeSha((await api(prefix + "/git/commits", "POST", change)).sha)
  try {
    await api(prefix + "/git/refs/heads/" + target.branch, "PATCH", { sha: commit, force: false })
  } catch (error) {
    if ([409, 422].includes(error.status)) {
      throw new CmsError(409, "저장 중 브랜치가 업데이트됐습니다. 글을 보관한 뒤 다시 시도하세요.")
    }
    throw error
  }
  return { ...record, sha: commit }
}
