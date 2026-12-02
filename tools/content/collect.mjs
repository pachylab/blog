import { createHash } from "node:crypto"
import { lstat, mkdir, readFile, readdir, realpath, utimes, writeFile } from "node:fs/promises"
import { dirname, join, posix, relative, resolve, sep } from "node:path"
import matter from "gray-matter"
import { visit } from "unist-util-visit"
import { parser } from "../web/markdown.mjs"
import { repository, repositoryId } from "../web/targets.mjs"
import { archiveDateKey } from "./archive-dates.mjs"
import { checkAttachment, checkAttachmentSize, imageExtension } from "./attachments.mjs"
import { readContentMarkdown } from "./frontmatter.mjs"
import { MetadataIssue, validateMetadata } from "./metadata.mjs"
import { checkReferences } from "./references.mjs"
import { ContentIssue, maxDocumentBytes, validateAuthorMarkdown } from "./validate.mjs"
import {
  categoryForFile,
  publicationPath,
  registry as defaultRegistry,
  sourceForFile,
  validateRegistry,
} from "./registry.mjs"

const excluded = new Set(["private", "templates", "meta", "_drafts", "samples", "malware-samples"])
const ownedMedia = /(?:^|\/)media\/([^/]+)\//
const rendererPaths =
  /^(?:404(?:\/|$)|static(?:\/|$)|tags(?:\/|$)|favicon\.ico$|sitemap\.xml$|index\.xml$|build-version\.json$)/
const under = (file, directory) => file === directory || file.startsWith(directory + "/")
const normalized = (path) => path.normalize("NFC").toLowerCase()
const hiddenName = (segment) => segment.startsWith(".") || excluded.has(segment.toLowerCase())
const folderIndex = (file) => /^(?:_?index)\.md$/.test(posix.basename(file))
const draft = (entry) => entry.data.draft === true

function safePath(path) {
  if (
    typeof path !== "string" ||
    path.split("/").some((part) => !part || part === "." || part === ".." || hiddenName(part)) ||
    /[\\:\u0000-\u001f\u007f?#]/.test(path)
  )
    throw new Error("Invalid published path: " + JSON.stringify(path))
  return path
}

function quartzPath(file) {
  return file
    .replace(/\s/g, "-")
    .replace(/&/g, "-and-")
    .replace(/%/g, "-percent")
    .replace(/(^|\/)_index\.md$/, "$1index.md")
}

function pageRoute(path) {
  return normalized(
    quartzPath(path)
      .replace(/\.md$/, "")
      .replace(/(?:^|\/)index$/, ""),
  )
}

async function fileInfo(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    return null
  }
}

async function readEntries(root, config) {
  const entries = new Map()

  async function visit(path) {
    safePath(path)
    const source = sourceForFile(config, path)
    if (!source) throw new Error("Invalid content path: " + path)
    if (!source.enabled || !source.publish) return
    const location = join(root, path)
    const info = await fileInfo(location)
    if (info?.isSymbolicLink()) throw new Error("Symlinks cannot be published: " + path)
    if (info?.isDirectory()) {
      for (const name of (await readdir(location)).sort()) {
        if (!hiddenName(name)) await visit(path + "/" + name)
      }
    } else if (info?.isFile() && (path.endsWith(".md") || imageExtension.test(path))) {
      entries.set(path, { source, info, path })
    }
  }

  for (const source of config.sources) {
    if (!source.enabled || !source.publish) continue
    if (source.repository !== repository || source.repositoryId !== repositoryId) {
      throw new Error("Only the checked-out content repository can be collected: " + source.id)
    }
    const path = safePath(source.root)
    const location = join(root, path)
    if (!(await fileInfo(location))) continue // An approved category can start empty.
    if ((await realpath(location)) !== location) {
      throw new Error("A content source root cannot use symlinks: " + path)
    }
    await visit(path)
  }
  return [...entries.values()].sort((a, b) => a.path.localeCompare(b.path, "en"))
}

function reserveRoutes(entries) {
  const paths = new Map()
  const routes = new Map()
  const indexPaths = new Set()
  function reserve(map, key, entry) {
    const other = map.get(key)
    if (other) throw new Error("Publication collision: " + other + " and " + entry)
    map.set(key, entry)
  }

  for (const entry of entries) {
    const path = normalized(quartzPath(safePath(entry.publishedPath)))
    const name = entry.path ?? entry.publishedPath
    if (rendererPaths.test(path.replace(/\.md$/, ""))) {
      throw new Error("Published path is reserved by Quartz: " + name)
    }
    reserve(paths, path, name)
    if (!path.endsWith(".md")) continue
    const route = pageRoute(path)
    reserve(routes, route, name)
    if (folderIndex(path)) indexPaths.add(route)
    for (const alias of entry.aliases ?? []) {
      const aliasRoute = pageRoute(alias + ".md")
      if (rendererPaths.test(aliasRoute)) throw new Error("Published alias is reserved: " + alias)
      reserve(routes, aliasRoute, name + " (alias " + alias + ")")
    }
  }

  for (const path of paths.keys()) {
    for (
      let directory = posix.dirname(path);
      directory !== ".";
      directory = posix.dirname(directory)
    ) {
      if (paths.has(directory) || (routes.has(directory) && !indexPaths.has(directory))) {
        throw new Error("Publication file and directory collision: " + directory)
      }
    }
  }
}

function documentAliases(entry, defaultPath, publishedPath) {
  const data = entry.data
  const input = data.aliases ?? data.alias ?? []
  const aliases = (Array.isArray(input) ? input : String(input).split(","))
    .map((alias) => String(alias).trim().replace(/^\//, "").replace(/\/$/, "/index"))
    .filter(Boolean)
    .map((alias) => safePath(alias))
  if (data.permalink && defaultPath !== publishedPath) aliases.push(defaultPath.slice(0, -3))
  return [...new Set(aliases)]
}

function linkCandidates(path) {
  return [path, path + ".md", posix.join(path, "index.md")]
}

// Explicit dot paths are relative to the note. For ambiguous bare paths,
// preserve Quartz's existing site-root route or alias.
function projectedLink(url, item, published, publicFiles, adjacent = false) {
  if (/^\/blog(?:[/?#]|$)/.test(url)) {
    const unmounted = url.slice("/blog".length)
    return unmounted.startsWith("/") ? unmounted : "/" + unmounted
  }
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(url)) return url
  const [path] = url.split(/[?#]/, 1)
  if (!path) return url
  let relativePath
  try {
    relativePath = decodeURI(path)
  } catch {
    return url
  }
  const explicit = /^\.{1,2}\//.test(relativePath)
  if (!explicit && linkCandidates(relativePath).some((candidate) => publicFiles.has(candidate))) {
    return url
  }
  const physicalDirectory = posix.dirname(item.path)
  const resolveTarget = (base) =>
    linkCandidates(posix.join(base, relativePath))
      .map((candidate) => published.get(candidate))
      .find(Boolean)
  const legacyTarget = explicit ? undefined : resolveTarget("content")
  const target = legacyTarget ?? resolveTarget(physicalDirectory)
  if (!target) return url
  const stagedNeighbor = posix.join(posix.dirname(item.publishedPath), relativePath)
  if (adjacent && explicit && linkCandidates(stagedNeighbor).includes(target)) return url
  return "/" + target.split("/").map(encodeURIComponent).join("/") + url.slice(path.length)
}

function projectLinks(item, published, publicFiles) {
  const edits = []
  const content = item.content
  visit(parser.parse(content), (node) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (start === undefined || end === undefined) return
    const text = content.slice(start, end)
    if (typeof node.url === "string" && ["image", "link", "definition"].includes(node.type)) {
      const replacement = projectedLink(
        node.url,
        item,
        published,
        publicFiles,
        node.type === "image",
      )
      if (replacement === node.url) return
      const separator = node.type === "definition" ? "]:" : "]("
      const urlStart = text.indexOf(node.url, text.indexOf(separator) + separator.length)
      if (urlStart >= 0)
        edits.push([start + urlStart, start + urlStart + node.url.length, replacement])
    } else if (node.type === "text") {
      for (const match of text.matchAll(/\[\[(\.{1,2}\/[^|\]\n]+)(?=[|\]])/g)) {
        const replacement = projectedLink(match[1], item, published, publicFiles)
        if (replacement !== match[1]) {
          const linkStart = start + match.index + 2
          edits.push([linkStart, linkStart + match[1].length, replacement])
        }
      }
    }
  })
  return edits
    .sort((a, b) => b[0] - a[0])
    .reduce(
      (result, [start, end, value]) => result.slice(0, start) + value + result.slice(end),
      content,
    )
}

export async function collectContent({
  root = process.cwd(),
  output,
  registry = defaultRegistry,
  revision,
  archiveDates,
}) {
  const config = validateRegistry(registry)
  root = await realpath(root)
  const staging = resolve(output)
  const rootRelative = relative(root, staging)
  if (
    !rootRelative ||
    config.sources.some(({ root }) => under(rootRelative.split(sep).join("/"), root))
  ) {
    throw new Error("Quartz staging directory overlaps a content source.")
  }
  const outputInfo = await fileInfo(staging)
  if (outputInfo && (!outputInfo.isDirectory() || (await readdir(staging)).length)) {
    throw new Error("Quartz staging directory must be empty.")
  }

  const candidates = await readEntries(root, config)
  const notes = new Map()
  const byContentId = new Map()
  for (const entry of candidates.filter(({ path }) => path.endsWith(".md"))) {
    if (entry.info.size > maxDocumentBytes) {
      throw new ContentIssue(
        "size",
        "문서 전체 크기는 250,000바이트까지입니다. 긴 글은 나누어 저장하세요.",
        { file: entry.path, status: 413 },
      )
    }
    const bytes = await readFile(join(root, entry.path))
    if (bytes.length > maxDocumentBytes) {
      throw new ContentIssue(
        "size",
        "문서 전체 크기는 250,000바이트까지입니다. 긴 글은 나누어 저장하세요.",
        { file: entry.path, status: 413 },
      )
    }
    let note
    try {
      const { data, content } = readContentMarkdown(bytes, { file: entry.path })
      const legacyDraft = data.draft === "true" || data.draft === "false"
      const metadata = legacyDraft ? { ...data, draft: data.draft === "true" } : data
      const original = bytes.toString("utf8")
      note = {
        ...entry,
        bytes,
        data: validateMetadata(metadata, { legacy: true }),
        content,
        lineOffset: original.slice(0, original.length - content.length).split("\n").length - 1,
      }
    } catch (error) {
      if (error instanceof ContentIssue) throw error
      throw new ContentIssue(
        error instanceof MetadataIssue ? "metadata:" + error.field : "frontmatter",
        error instanceof MetadataIssue
          ? error.message
          : "UTF-8 YAML 메타데이터와 구분선을 확인하세요.",
        { file: entry.path },
      )
    }
    const { contentId } = note.data
    if (contentId) {
      const earlier = byContentId.get(contentId)
      if (earlier) {
        throw new Error("Duplicate contentId: " + earlier + " and " + entry.path)
      }
      byContentId.set(contentId, entry.path)
    }
    validateAuthorMarkdown(note.content, { file: entry.path, lineOffset: note.lineOffset })
    notes.set(entry.path, note)
  }
  const hiddenFolders = [...notes.values()]
    .filter((entry) => draft(entry) && folderIndex(entry.path) && entry.path !== "content/index.md")
    .map((entry) => posix.dirname(entry.path))
  const hidden = (entry) =>
    (entry.data && draft(entry)) || hiddenFolders.some((prefix) => under(entry.path, prefix))
  const items = []
  const documents = new Map()

  for (const entry of notes.values()) {
    if (hidden(entry)) continue
    const publishedPath = publicationPath(config, entry.path, entry.data)
    const aliases = documentAliases(entry, publicationPath(config, entry.path), publishedPath)
    const category = categoryForFile(config, entry.path, entry.data.categoryId)
    if (entry.data.categoryId && !category) {
      throw new Error("Unknown document category: " + entry.path)
    }
    const categoryId = category?.id ?? null
    const item = { ...entry, kind: "document", publishedPath, aliases, categoryId }
    documents.set(entry.path, item)
    items.push(item)
  }

  for (const entry of candidates.filter(({ path }) => imageExtension.test(path))) {
    if (hidden(entry)) continue
    const media = ownedMedia.exec(entry.path)
    let publishedPath = publicationPath(config, entry.path)
    let categoryId = categoryForFile(config, entry.path)?.id ?? null
    if (media) {
      const directory = entry.path.slice(0, media.index + (media.index > 0 ? 1 : 0))
      const notePath = posix.join(directory, media[1] + ".md")
      const owner = documents.get(notePath)
      if (!owner) continue // Media from an unpublished or missing owner is not emitted.
      publishedPath = posix.join(
        posix.dirname(owner.publishedPath),
        posix.relative(directory, entry.path),
      )
      categoryId = owner.categoryId
    }
    checkAttachmentSize(entry.path, entry.info.size)
    const bytes = await readFile(join(root, entry.path))
    checkAttachment(entry.path, bytes)
    items.push({
      ...entry,
      kind: "attachment",
      publishedPath,
      categoryId,
      bytes,
    })
  }

  for (const category of config.categories) {
    const source = config.sources.find(({ id }) => id === category.sourceId)
    // Hiding a category changes discovery, not the availability of an existing URL.
    if (!source?.enabled || !source.publish) continue
    const publishedPath = posix.join(category.urlPath, "index.md")
    if (
      items.some(
        (item) => normalized(quartzPath(item.publishedPath)) === normalized(publishedPath),
      ) ||
      notes.has(posix.join(category.path, "index.md")) ||
      notes.has(posix.join(category.path, "_index.md")) ||
      hiddenFolders.some((prefix) => under(category.path, prefix))
    )
      continue
    const bytes = Buffer.from(
      matter.stringify(
        { content: "" },
        {
          title: category.name,
          description: category.description,
          categoryId: category.id,
          listing: true,
        },
      ),
    )
    items.push({ source, kind: "category", publishedPath, categoryId: category.id, bytes })
  }

  reserveRoutes(items)
  const published = new Map(
    items.filter((entry) => entry.path).map((entry) => [entry.path, entry.publishedPath]),
  )
  const publicFiles = new Set(
    items.flatMap(({ publishedPath, aliases }) => [
      publishedPath,
      ...(aliases ?? []).map((alias) => alias + ".md"),
    ]),
  )
  const bodies = new Map()
  for (const item of documents.values()) {
    if (archiveDates) {
      item.archivedModified = archiveDates.get(archiveDateKey(item.path))
      if (item.archivedModified === undefined) {
        throw new Error("Archive dates are incomplete for the selected Markdown inputs.")
      }
    }
    const body = projectLinks(item, published, publicFiles)
    bodies.set(item.path, body)
    if (item.data.permalink || item.data.aliases || item.data.alias) {
      const { permalink, alias, aliases: previous, ...data } = item.data
      item.stagedBytes = matter.stringify(
        { content: body },
        {
          ...data,
          ...(item.aliases.length && { aliases: item.aliases }),
        },
      )
    } else if (body !== item.content) {
      const original = item.bytes.toString("utf8")
      item.stagedBytes = original.endsWith(item.content)
        ? original.slice(0, original.length - item.content.length) + body
        : matter.stringify({ content: body }, item.data)
    }
  }
  checkReferences(items, bodies)
  await mkdir(staging, { recursive: true })
  const files = []
  for (const entry of items.sort((a, b) => a.publishedPath.localeCompare(b.publishedPath, "en"))) {
    const file = join(staging, entry.publishedPath)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, entry.stagedBytes ?? entry.bytes, { flag: "wx" })
    if (entry.info) {
      const modified = entry.archivedModified ?? entry.info.mtime
      await utimes(file, entry.info.atime, modified)
    }
    files.push({
      kind: entry.kind,
      sourceId: entry.source.id,
      categoryId: entry.categoryId,
      physicalPath: entry.path ?? null,
      publishedPath: entry.publishedPath,
      sha256: createHash("sha256").update(entry.bytes).digest("hex"),
    })
  }
  return { revision, files }
}
