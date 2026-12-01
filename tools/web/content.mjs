import { createHash } from "node:crypto"
import matter from "gray-matter"
import { dump, JSON_SCHEMA, load } from "js-yaml"
import { visit } from "unist-util-visit"
import { parser, renderMarkdown } from "./markdown.mjs"

export const repository = "pachylab/blog"
export const repositoryId = 1247492506
export const branch = "codex/mvp"
export const maxInput = 4_200_000
const prefix = "/repos/" + repository
const ref = "/heads/" + branch
const categories = new Set(["physical-ai", "wiki", "journal"])
const ignored = new Set(["private", "templates", "meta", "_drafts", "media"])
const component = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._-]*$/u
const slug = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/
const shaPattern = /^[a-f0-9]{40}$/
const maxMarkdown = 250_000
const maxAssets = 2_900_000
const maxImage = 2_000_000
const parseOptions = { engines: { yaml: (source) => load(source, { schema: JSON_SCHEMA }) } }

export class CmsError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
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

export function safeSha(value) {
  if (typeof value !== "string" || !shaPattern.test(value)) {
    throw new CmsError(400, "Git 버전이 올바르지 않습니다.")
  }
  return value
}

function validNote(name) {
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
    if (!validNote(input.path)) throw new CmsError(400, "편집 가능한 Markdown 경로를 선택하세요.")
    return input.path
  }
  if (
    !categories.has(input.category) ||
    typeof input.slug !== "string" ||
    input.slug.length > 80 ||
    !slug.test(input.slug)
  ) {
    throw new CmsError(400, "카테고리와 영문 소문자 URL 이름을 확인하세요.")
  }
  const subcategory = input.subcategory ?? ""
  if (typeof subcategory !== "string" || subcategory.length > 100) {
    throw new CmsError(400, "하위 카테고리 경로를 확인하세요.")
  }
  const folders = subcategory ? subcategory.split("/") : []
  if (folders.length > 5 || folders.some((part) => !slug.test(part) || ignored.has(part))) {
    throw new CmsError(400, "하위 카테고리에 영문 소문자, 숫자, 하이픈을 사용하세요.")
  }
  return ["content", input.category, ...folders, input.slug + ".md"].join("/")
}

function markdownBody(value, publishing = false) {
  if (typeof value !== "string" || Buffer.byteLength(value) > maxMarkdown) {
    throw new CmsError(400, "Markdown은 250 KB까지 입력할 수 있습니다.")
  }
  if (publishing) {
    visit(parser.parse(value), (node) => {
      if (node.type === "html")
        throw new CmsError(400, "게시글에는 HTML 대신 Markdown을 사용하세요.")
      if (typeof node.url === "string") {
        const protocol = node.url
          .trim()
          .match(/^([a-z][a-z0-9+.-]*):/i)?.[1]
          .toLowerCase()
        if (protocol && !["http", "https", "mailto"].includes(protocol)) {
          throw new CmsError(400, "링크에는 상대 주소, HTTPS 또는 이메일 주소를 사용하세요.")
        }
      }
    })
  }
  return value
}

const imageType = (data) => {
  if (data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return ["png", "image/png"]
  if (data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return ["jpg", "image/jpeg"]
  if (["GIF87a", "GIF89a"].includes(data.toString("ascii", 0, 6))) return ["gif", "image/gif"]
  if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP")
    return ["webp", "image/webp"]
  throw new CmsError(400, "PNG, JPEG, GIF, WebP 이미지만 업로드할 수 있습니다.")
}

function image(bytes, file) {
  if (
    typeof bytes !== "string" ||
    bytes.length > Math.ceil(maxImage / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)
  ) {
    throw new CmsError(400, "2 MB 이하 이미지를 첨부하세요.")
  }
  const data = Buffer.from(bytes, "base64")
  if (data.length === 0 || data.length > maxImage || data.toString("base64") !== bytes) {
    throw new CmsError(400, "이미지 형식이나 크기를 확인하세요.")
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
    throw new CmsError(400, "첨부 이미지 목록을 확인하세요.")
  const assets = new Map()
  let size = 0
  for (const bytes of values) {
    const asset = image(bytes, file)
    if (assets.has(asset.path)) continue
    size += asset.size
    if (size > maxAssets)
      throw new CmsError(413, "한 번에 추가할 수 있는 이미지 용량은 2.9 MB입니다.")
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

async function snapshot(api) {
  const reference = await api(prefix + "/git/ref" + ref)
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

export async function listNotes(api, query = "") {
  const search = query.trim().toLocaleLowerCase("ko").slice(0, 160)
  const { entries } = await snapshot(api)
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

export async function openNote(api, path) {
  if (!validNote(path)) throw new CmsError(400, "편집 가능한 Markdown 경로를 선택하세요.")
  const { entries } = await snapshot(api)
  const note = await read(api, entries.get(path))
  return {
    path,
    title: String(note.data.title ?? fallbackTitle(path)),
    tags: Array.isArray(note.data.tags) ? note.data.tags.map(String) : [],
    markdown: note.content,
    revision: note.revision,
  }
}

export async function preview(input) {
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
  return renderMarkdown(body, { base: postUrl(path), attachments })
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

export async function publish(api, input, now = Date.now()) {
  const path = notePath(input)
  const body = markdownBody(input.markdown, true)
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 160) {
    throw new CmsError(400, "제목은 1~160자로 입력하세요.")
  }
  if (
    !Array.isArray(input.tags) ||
    input.tags.length > 20 ||
    input.tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.length > 48)
  ) {
    throw new CmsError(400, "태그는 각각 48자, 최대 20개까지 입력하세요.")
  }
  const references = new Set()
  visit(parser.parse(body), "image", (node) => {
    references.add(node.url)
  })
  const assets = images(input, path).filter((asset) => references.has(asset.relative))
  const { head, tree, entries } = await snapshot(api)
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
  const raw =
    "---\n" +
    dump(data, { schema: JSON_SCHEMA }) +
    "---\n" +
    (body.endsWith("\n") ? body : body + "\n")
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
  const commit = safeSha(
    (
      await api(prefix + "/git/commits", "POST", {
        message: "Publish " + path.slice("content/".length),
        tree: newTree,
        parents: [head],
      })
    ).sha,
  )
  try {
    await api(prefix + "/git/refs" + ref, "PATCH", { sha: commit, force: false })
  } catch (error) {
    if ([409, 422].includes(error.status)) {
      throw new CmsError(409, "저장 중 브랜치가 업데이트됐습니다. 글을 보관한 뒤 다시 시도하세요.")
    }
    throw error
  }
  return { sha: commit, revision, path, route: postUrl(path), unchanged: false }
}

export async function publication(api, sha, path, origin, request = fetch) {
  safeSha(sha)
  if (!validNote(path)) throw new CmsError(400, "게시글 주소를 확인하세요.")
  const query = new URLSearchParams({ branch, head_sha: sha, per_page: "10" })
  const { workflow_runs: runs } = await api(
    prefix + "/actions/workflows/mvp-verify.yml/runs?" + query,
  )
  const run = runs?.find(
    (candidate) => candidate.head_sha === sha && candidate.head_branch === branch,
  )
  if (!run) return { state: "queued" }
  const result = { actions: "https://github.com/" + repository + "/actions/runs/" + Number(run.id) }
  if (run.status === "queued" || run.status === "requested") return { ...result, state: "queued" }
  if (run.status !== "completed") return { ...result, state: "building" }
  if (run.conclusion !== "success") {
    const id = Number(run.id)
    const attempt = run.run_attempt ? "/attempts/" + Number(run.run_attempt) : ""
    const { jobs } = await api(prefix + "/actions/runs/" + id + attempt + "/jobs?per_page=100")
    const verify = jobs?.find((job) => job.name === "verify")
    const build = verify?.steps?.find((step) =>
      ["Build Quartz preview", "Run npm run web:build"].includes(step.name),
    )
    if (build?.conclusion !== "success") return { ...result, state: "buildFailed" }
    const deploy = verify.steps?.find(
      (step) => step.name === "Request Vercel preview when a project hook is configured",
    )
    if (deploy?.conclusion === "failure") return { ...result, state: "deploymentFailed" }
  }
  try {
    const version = await request(origin + "/blog/build-version.json", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6_000),
    })
    if (version.ok && (await version.json()).revision === sha) {
      const url = origin + postUrl(path)
      const page = await request(url, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(6_000),
      })
      if (page.ok && page.headers.get("content-type")?.includes("text/html"))
        return { ...result, state: "published", url }
      return { ...result, state: "deploymentFailed" }
    }
  } catch {
    // The live version endpoint may be temporarily unavailable during deployment.
  }
  try {
    const { statuses } = await api(prefix + "/commits/" + sha + "/status")
    const hosting = statuses?.find(
      (item) => item.context === "Vercel" || item.context === "Vercel – pachylab-blog-preview",
    )
    if (["failure", "error"].includes(hosting?.state))
      return { ...result, state: "deploymentFailed" }
  } catch {
    // The exact served revision remains sufficient when status metadata is unavailable.
  }
  return { ...result, state: "deploying" }
}
