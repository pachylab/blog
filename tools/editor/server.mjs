import { execFile } from "node:child_process"
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { readContentMarkdown } from "../content/frontmatter.mjs"
import { toHtml } from "hast-util-to-html"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"

import {
  parseRegistry,
  registryPath,
  sourceForFile,
  categoryForFile,
  isCategoryVisible,
} from "../content/registry.mjs"
import { editableMetadata, legacyDocumentId, MetadataIssue } from "../content/metadata.mjs"
import { readCheckoutTemplates } from "../content/templates.mjs"
import { checkAttachment, detectImageExtension } from "../content/attachments.mjs"
import { collectContent } from "../content/collect.mjs"
import {
  CmsError,
  prepareNoteFile,
  requireWritableSource,
  notePath,
  validNote,
  publicNoteUrl,
} from "../web/content.mjs"
import { ContentIssue, validateAuthorMarkdown } from "../content/validate.mjs"

const exec = promisify(execFile)
const root = await realpath(process.cwd())
const content = path.join(root, "content")
const branch = "codex/mvp"
const port = Number(process.env.PACHYLAB_EDITOR_PORT ?? 4173)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid editor port.")

const host = "127.0.0.1:" + port
const origin = "http://" + host
const generatedPassword = !process.env.PACHYLAB_EDITOR_PASSWORD
const password = process.env.PACHYLAB_EDITOR_PASSWORD ?? randomBytes(24).toString("base64url")
if (password.length < 16) throw new Error("Use a password of at least 16 characters.")
const hash = (value) => createHash("sha256").update(value).digest("hex")
const passwordHash = Buffer.from(hash(password), "hex")
const childEnv = { ...process.env }
delete childEnv.PACHYLAB_EDITOR_PASSWORD
const git = (...args) => exec("git", args, { cwd: root, env: childEnv })
const assetPattern = /^[a-f0-9]{32}\.(png|jpg|gif|webp)$/
const renderer = unified().use(remarkParse).use(remarkGfm).use(remarkRehype)
let session
let busy = false

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function assertCheckout() {
  if ((await git("rev-parse", "--show-toplevel")).stdout.trim() !== root) {
    throw new Error("Start the editor from the repository root.")
  }
  if ((await git("branch", "--show-current")).stdout.trim() !== branch) {
    throw new RequestError(409, "편집하려면 codex/mvp 개발 브랜치를 사용하세요.")
  }
  if ((await realpath(content)) !== content) throw new Error("Unexpected content directory.")
}

async function readRegistry() {
  const file = path.join(root, registryPath)
  try {
    if (!(await lstat(file)).isFile()) throw new Error()
    return parseRegistry(await readFile(file, "utf8"))
  } catch {
    throw new RequestError(422, "체크아웃의 콘텐츠 레지스트리를 읽을 수 없습니다.")
  }
}

function editableCategory(registry, category) {
  return (
    category &&
    isCategoryVisible(registry, category) &&
    registry.sources.find((source) => source.id === category.sourceId)?.access === "edit"
  )
}

function identity(input, registry, writable = false) {
  const file = notePath(input, registry)
  if (writable) requireWritableSource(registry, file)
  const parts = file.split("/").slice(1)
  const slug = parts.pop().slice(0, -3)
  return { path: file, slug, parts }
}

async function checkedDirectory(parts, create = false) {
  if (!(await lstat(content)).isDirectory())
    throw new RequestError(409, "일반 콘텐츠 폴더만 사용할 수 있습니다.")
  let directory = content
  for (const part of parts) {
    directory = path.join(directory, part)
    if (create)
      await mkdir(directory).catch((error) => {
        if (error.code !== "EEXIST") throw error
      })
    const stat = await lstat(directory)
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new RequestError(409, "일반 폴더만 사용할 수 있습니다.")
  }
  return directory
}

async function getNote(key) {
  try {
    const directory = await checkedDirectory(key.parts)
    const file = path.join(directory, key.slug + ".md")
    if (!(await lstat(file)).isFile())
      throw new RequestError(409, "일반 Markdown 파일만 사용할 수 있습니다.")
    const bytes = await readFile(file)
    let parsed
    try {
      parsed = readContentMarkdown(bytes)
    } catch {
      throw new RequestError(422, key.path + " — UTF-8 인코딩과 YAML 메타데이터를 확인하세요.")
    }
    return { key, data: parsed.data, body: parsed.content, rev: hash(bytes), file }
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

function noteJson(note, registry) {
  const file = note.key.path
  const source = sourceForFile(registry, file)
  const category = categoryForFile(registry, file, note.data.categoryId)
  return {
    path: file,
    slug: note.key.slug,
    category: category?.id ?? null,
    sourceId: source.id,
    writable: source.access === "edit" && source.publish,
    contentId: note.data.contentId ?? legacyDocumentId(file),
    url: publicNoteUrl(registry, file, note.data),
    metadata: note.data,
    title: String(note.data.title ?? note.key.slug),
    tags: Array.isArray(note.data.tags) ? note.data.tags : [],
    markdown: note.body,
    revision: note.rev,
  }
}

async function listNotes(registry) {
  const notes = []
  async function walk(directory, source) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.relative(root, path.join(directory, entry.name)).split(path.sep).join("/")
      const probe = entry.isDirectory() ? file + "/document.md" : file
      if (!validNote(probe) || sourceForFile(registry, probe)?.id !== source.id) continue
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), source)
      else if (entry.isFile()) {
        const note = await getNote(identity({ path: file }, registry))
        if (!note) continue
        const { path: notePath, category, slug, title, writable } = noteJson(note, registry)
        notes.push({ path: notePath, category, slug, title, writable })
      }
    }
  }
  for (const source of registry.sources.filter((row) => row.enabled)) {
    const directory = await checkedDirectory(source.root.split("/").slice(1)).catch((error) => {
      if (error.code === "ENOENT") return null
      throw error
    })
    if (directory) await walk(directory, source)
  }
  return notes.sort((a, b) => a.title.localeCompare(b.title, "ko"))
}

function requireRevision(note, revision) {
  if ((note?.rev ?? null) !== (revision ?? null)) {
    throw new RequestError(409, "글이 변경됐습니다. 목록에서 다시 열어 최신 버전을 확인하세요.")
  }
}

async function saveNote(input, registry) {
  const key = identity(input, registry, true)
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 160) {
    throw new RequestError(400, "제목은 1~160자로 입력하세요.")
  }
  if (
    !Array.isArray(input.tags) ||
    input.tags.length > 20 ||
    input.tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.length > 48)
  )
    throw new RequestError(400, "태그는 각각 48자, 최대 20개까지 입력하세요.")
  const previous = await getNote(key)
  if (input.path && !previous) throw new RequestError(404, "편집할 글을 찾을 수 없습니다.")
  requireRevision(previous, input.revision)

  const today = new Date().toISOString().slice(0, 10)
  let data
  try {
    data = editableMetadata(previous?.data, input, {
      isNew: !previous,
      file: key.path,
      date: today,
    })
  } catch (error) {
    if (!(error instanceof MetadataIssue)) throw error
    throw new RequestError(400, key.path + " — " + error.message)
  }
  const categoryId = input.categoryId ?? (!previous ? input.category : undefined)
  if (categoryId !== undefined) {
    const category = registry.categories.find((entry) => entry.id === categoryId && entry.enabled)
    if (!editableCategory(registry, category))
      throw new RequestError(400, "활성 편집 분류를 선택하세요.")
    requireWritableSource(registry, category.path + "/document.md")
    data.categoryId = category.id
  }
  const raw = prepareNoteFile(data, input.markdown, key.path)
  const directory = await checkedDirectory(key.parts, true)
  const file = path.join(directory, key.slug + ".md")
  const temp = path.join(directory, "." + randomBytes(12).toString("hex") + ".tmp")
  try {
    await writeFile(temp, raw, { flag: "wx" })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
  return noteJson({ key, data, body: input.markdown, rev: hash(raw) }, registry)
}

async function upload(input, registry) {
  const key = identity(input, registry, true)
  if (typeof input.bytes !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.bytes)) {
    throw new RequestError(400, "이미지 파일을 읽을 수 없습니다.")
  }
  const bytes = Buffer.from(input.bytes, "base64")
  if (bytes.length > 5 * 1024 * 1024)
    throw new RequestError(413, "이미지는 5 MiB까지 첨부할 수 있습니다.")
  const file = hash(bytes).slice(0, 32) + "." + detectImageExtension(bytes)
  checkAttachment(["content", ...key.parts, "media", key.slug, file].join("/"), bytes)
  const directory = await checkedDirectory([...key.parts, "media", key.slug], true)
  const targetFile = path.join(directory, file)
  try {
    await writeFile(targetFile, bytes, { flag: "wx" })
  } catch (error) {
    if (error.code !== "EEXIST") throw error
    const existing = await lstat(targetFile)
    if (
      !existing.isFile() ||
      existing.size !== bytes.length ||
      !(await readFile(targetFile)).equals(bytes)
    )
      throw new RequestError(409, "기존 첨부파일을 확인하세요.")
  }
  return { markdown: "![](./media/" + encodeURIComponent(key.slug) + "/" + file + ")" }
}

async function preview(input, registry) {
  const key = identity(input, registry)
  if (typeof input.markdown !== "string" || Buffer.byteLength(input.markdown) > 250_000) {
    throw new RequestError(400, "미리보기 입력을 확인하세요.")
  }
  let markup = input.markdown
  const prefix = "./media/" + encodeURIComponent(key.slug) + "/"
  let totalBytes = 0
  for (const url of new Set(
    [...markup.matchAll(/!\[[^\]\n]*\]\(([^\s)]+)\)/g)].map((match) => match[1]),
  )) {
    if (!url.startsWith(prefix)) continue
    const file = url.slice(prefix.length)
    if (!assetPattern.test(file)) continue
    const directory = await checkedDirectory([...key.parts, "media", key.slug])
    const asset = path.join(directory, file)
    const stat = await lstat(asset)
    if (!stat.isFile() || totalBytes + stat.size > 8 * 1024 * 1024) continue
    const bytes = await readFile(asset)
    totalBytes += bytes.length
    const type = detectImageExtension(bytes)
    const mime = type === "jpg" ? "jpeg" : type
    markup = markup.replaceAll(
      "(" + url + ")",
      "(data:image/" + mime + ";base64," + bytes.toString("base64") + ")",
    )
  }
  return { html: toHtml(await renderer.run(renderer.parse(markup))) }
}

async function commitNote(input, registry) {
  const note = await getNote(identity(input, registry, true))
  if (!note) throw new RequestError(404, "먼저 글을 저장하세요.")
  requireRevision(note, input.revision)
  validateAuthorMarkdown(note.body, { file: note.key.path })
  if ((await git("diff", "--cached", "--name-only")).stdout.trim()) {
    throw new RequestError(409, "스테이징된 변경을 먼저 처리하세요.")
  }
  const paths = [path.relative(root, note.file)]
  const { parts, slug } = note.key
  const imagePrefix = "./media/" + encodeURIComponent(slug) + "/"
  const linkedAssets = new Set(
    [...note.body.matchAll(/!\[[^\]\n]*\]\(([^\s)]+)\)/g)]
      .map((match) => match[1])
      .filter((link) => link.startsWith(imagePrefix))
      .map((link) => link.slice(imagePrefix.length))
      .filter((file) => assetPattern.test(file)),
  )
  for (const file of linkedAssets) {
    const directory = await checkedDirectory([...parts, "media", slug])
    const asset = path.join(directory, file)
    if (!(await lstat(asset)).isFile()) throw new RequestError(409, "첨부 이미지가 누락됐습니다.")
    paths.push(path.relative(root, asset))
  }
  const output = await mkdtemp(path.join(tmpdir(), "pachylab-editor-"))
  try {
    try {
      const directory = path.join(output, "content")
      const manifestFile = path.join(output, "origins.json")
      const { stdout } = await git("rev-parse", "HEAD")
      const manifest = await collectContent({
        root,
        registry,
        output: directory,
        revision: stdout.trim(),
      })
      const entry = manifest.files.find((item) => item.physicalPath === note.key.path)
      if (!entry)
        throw new RequestError(422, "비공개 문서와 발행 제외 소스는 커밋 발행할 수 없습니다.")
      await writeFile(manifestFile, JSON.stringify(manifest))
      const publicDir = path.join(output, "public")
      await exec(
        "npm",
        ["run", "quartz", "--", "build", "--directory", directory, "--output", publicDir],
        {
          cwd: root,
          env: { ...childEnv, PACHYLAB_CONTENT_ORIGIN_MANIFEST: manifestFile },
          timeout: 120_000,
        },
      )
      const finalNote = await getNote(note.key)
      requireRevision(finalNote, note.rev)
      const route = decodeURIComponent(
        publicNoteUrl(registry, note.key.path, note.data).slice("/blog/".length),
      )
      const html = !route || route.endsWith("/") ? route + "index.html" : route + ".html"
      const builtNote = await lstat(path.join(publicDir, html))
      if (!builtNote.isFile()) throw new Error("Missing build output.")
    } catch (error) {
      if (error instanceof RequestError || error instanceof ContentIssue) throw error
      throw new RequestError(
        422,
        "Quartz 빌드에 실패했거나 글이 출력되지 않았습니다. 로컬에 저장한 글은 유지됩니다.",
      )
    }
    await assertCheckout()
    const latestRegistry = await readRegistry()
    const committed = await git("show", "HEAD:" + registryPath).catch(() => null)
    if (!committed || JSON.stringify(parseRegistry(committed.stdout)) !== JSON.stringify(registry))
      throw new RequestError(409, "글을 발행하기 전에 현재 콘텐츠 구조를 Git에 저장하세요.")
    if (JSON.stringify(latestRegistry) !== JSON.stringify(registry))
      throw new RequestError(409, "콘텐츠 구조가 변경됐습니다. 다시 확인하세요.")
    await git("add", "--", ...paths)
    try {
      await git(
        "commit",
        "--only",
        "-m",
        "Publish " + note.key.path.slice("content/".length),
        "--",
        ...paths,
      )
    } catch (error) {
      await git("restore", "--staged", "--", ...paths)
      if (error.stdout?.includes("nothing to commit"))
        throw new RequestError(409, "커밋할 변경이 없습니다.")
      throw new RequestError(
        422,
        "Git 커밋에 실패했습니다. Git 작성자 설정과 작업 트리 상태를 확인하세요.",
      )
    }
    return { sha: (await git("rev-parse", "HEAD")).stdout.trim() }
  } finally {
    await rm(output, { recursive: true, force: true })
  }
}

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(data))
}

async function json(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new RequestError(415, "JSON 요청만 허용됩니다.")
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 7_100_000) throw new RequestError(413, "요청이 너무 큽니다.")
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks))
  } catch {
    throw new RequestError(400, "잘못된 JSON 요청입니다.")
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new RequestError(400, "잘못된 JSON 요청입니다.")
  return data
}

const pages = new Map([
  ["/", ["index.html", "text/html"]],
  ["/editor.js", ["editor.js", "application/javascript"]],
  ["/markdown-input.js", ["../web/admin/markdown-input.js", "application/javascript"]],
  ["/editor.css", ["editor.css", "text/css"]],
])
const mutations = new Map([
  ["/api/save", saveNote],
  ["/api/upload", upload],
  ["/api/commit", commitNote],
])
const cookie = (token, age) =>
  "pachylab_session=" + token + "; HttpOnly; SameSite=Strict; Path=/api; Max-Age=" + age

async function route(req, res) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
  )
  if (req.headers.host !== host) return send(res, 403, { error: "루프백 주소로 접속하세요." })
  const url = new URL(req.url, origin)
  if (req.method === "GET" && pages.has(url.pathname)) {
    const [filename, type] = pages.get(url.pathname)
    res.writeHead(200, { "Content-Type": type + "; charset=utf-8" })
    res.end(await readFile(new URL(filename, import.meta.url)))
    return
  }
  if (req.method === "POST" && req.headers.origin !== origin)
    return send(res, 403, { error: "요청 출처를 확인할 수 없습니다." })
  const token = (req.headers.cookie ?? "")
    .split(/;\s*/)
    .find((entry) => entry.startsWith("pachylab_session="))
    ?.slice(17)
  const authorized = Boolean(session && session.token === token && session.expires > Date.now())
  if (req.method === "GET" && url.pathname === "/api/session") return send(res, 200, { authorized })
  if (req.method === "POST" && url.pathname === "/api/login") {
    const input = await json(req)
    const provided = typeof input.password === "string" ? input.password : ""
    if (!timingSafeEqual(Buffer.from(hash(provided), "hex"), passwordHash)) {
      return send(res, 401, { error: "비밀번호를 확인하세요." })
    }
    session = { token: randomBytes(32).toString("hex"), expires: Date.now() + 3_600_000 }
    res.setHeader("Set-Cookie", cookie(session.token, 3600))
    return send(res, 200, { authorized: true })
  }
  if (!authorized) return send(res, 401, { error: "관리자 로그인이 필요합니다." })
  if (req.method === "POST" && url.pathname === "/api/logout") {
    session = undefined
    res.setHeader("Set-Cookie", cookie("", 0))
    return send(res, 200, { authorized: false })
  }
  const registry = await readRegistry()
  if (req.method === "GET" && url.pathname === "/api/structure")
    return send(res, 200, {
      registry,
      templates: await readCheckoutTemplates(root),
      writableCategories: registry.categories
        .filter((row) => editableCategory(registry, row))
        .map((row) => row.id),
    })
  if (req.method === "GET" && url.pathname === "/api/notes")
    return send(res, 200, await listNotes(registry))
  if (req.method === "GET" && url.pathname === "/api/note") {
    const note = await getNote(identity(Object.fromEntries(url.searchParams), registry))
    return note
      ? send(res, 200, noteJson(note, registry))
      : send(res, 404, { error: "글을 찾을 수 없습니다." })
  }
  if (req.method === "POST" && url.pathname === "/api/preview") {
    return send(res, 200, await preview(await json(req), registry))
  }
  if (req.method === "POST" && mutations.has(url.pathname)) {
    if (busy) return send(res, 409, { error: "다른 저장 작업이 진행 중입니다." })
    busy = true
    try {
      await assertCheckout()
      return send(res, 200, await mutations.get(url.pathname)(await json(req), registry))
    } finally {
      busy = false
    }
  }
  send(res, 404, { error: "요청한 기능을 찾을 수 없습니다." })
}

await assertCheckout()
createServer((req, res) => {
  route(req, res).catch((error) => {
    const known =
      error instanceof RequestError || error instanceof ContentIssue || error instanceof CmsError
    if (!res.headersSent)
      send(res, known ? error.status : 500, {
        error: known ? error.message : "편집기 오류가 발생했습니다.",
        ...(error instanceof CmsError && error.issue ? { issue: error.issue } : {}),
        ...(error instanceof ContentIssue
          ? { issue: { file: error.file, line: error.line, rule: error.rule } }
          : {}),
      })
    else res.end()
    if (!known) console.error(error.message)
  })
}).listen(port, "127.0.0.1", () => {
  console.log("Pachylab editor " + origin)
  if (generatedPassword) console.log("이번 실행의 관리자 비밀번호 " + password)
})
