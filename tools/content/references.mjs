import { posix } from "node:path"
import GithubSlugger, { slug } from "github-slugger"
import { toString } from "mdast-util-to-string"
import { visit } from "unist-util-visit"
import { parser } from "../web/markdown.mjs"
import { pagesOrigin, previewTarget, productionTarget } from "../web/targets.mjs"
import { ContentIssue } from "./issue.mjs"

// The currently public About source already contains these six unresolved paths.
// They have no destination in the checkout and are rendered as plain text.
const existingAbout = new Set([
  "[[maps/pwn|System Hacking]]",
  "[[maps/re|Reverse Engineering]]",
  "[[maps/malware|Malware Analysis]]",
  "[[maps/dfir|Digital Forensics]]",
  "[[maps/crypto|Cryptography]]",
  "[[maps/cs|Computer Science]]",
])
const origins = new Set([
  previewTarget.blogOrigin,
  productionTarget.blogOrigin,
  productionTarget.adminOrigin,
  pagesOrigin,
])
const staticRoutes = new Set(["favicon.ico", "sitemap.xml", "index.xml", "build-version.json"])
const wikiReferences = /!?\[\[([^|\]\n]+)(?:\|[^\]\n]*)?\]\]/g

function route(value) {
  return value
    .replace(/^\/+|\/+$/g, "")
    .replace(/\s/g, "-")
    .replace(/&/g, "-and-")
    .replace(/%/g, "-percent")
    .replace(/\.(?:html|md)$/, "")
    .replace(/(?:^|\/)_?index$/, "")
}

function documentAnchors(item, tree) {
  const ids = new Set()
  const naming = new GithubSlugger()
  const inferred = item.data?.title
    ? undefined
    : tree.children.find((node) => node.type === "heading" && node.depth === 1)
  visit(tree, (node) => {
    if (node.type === "heading" && node !== inferred) ids.add(naming.slug(toString(node)))
    if (node.type === "text") {
      const block = /\^([-_A-Za-z0-9]+)$/.exec(node.value)
      if (block) ids.add(block[1])
    }
    if (node.type === "footnoteDefinition") ids.add("user-content-fn-" + node.identifier)
    if (node.type === "footnoteReference") ids.add("user-content-fnref-" + node.identifier)
  })
  return ids
}

function localReference(url, kind) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
    const absolute = new URL(url, productionTarget.blogOrigin)
    if (
      !["http:", "https:", ...(kind === "image" ? [] : ["mailto:"])].includes(absolute.protocol)
    ) {
      throw new Error("Unsupported reference protocol")
    }
    if (!origins.has(absolute.origin) || !/^\/blog(?:\/|$)/.test(absolute.pathname)) return null
    url = absolute.pathname.slice(5) + absolute.hash
  }
  const [path, anchor] = url.split("#", 2)
  return [decodeURI(path.split("?", 1)[0]), anchor === undefined ? "" : decodeURIComponent(anchor)]
}

export function checkReferences(items, bodies) {
  const destinations = new Map()
  const names = new Map()
  const parsed = new Map()
  const tagRoutes = new Set(["tags"])
  for (const item of items) {
    if (item.kind === "document") {
      const body = bodies.get(item.path)
      const tree = parser.parse(body)
      parsed.set(item.path, { tree, body, anchors: documentAnchors(item, tree) })
      for (const tag of item.data.tags ?? []) tagRoutes.add("tags/" + route(tag))
    }
    for (const path of [item.publishedPath, ...(item.aliases ?? [])]) {
      const key = route(path)
      destinations.set(key, item)
      const name = posix.basename(key)
      if (!names.has(name)) names.set(name, [])
      names.get(name).push(item)
    }
  }

  for (const item of items) {
    if (item.kind !== "document") continue
    const { tree, body } = parsed.get(item.path)
    const except = item.path === "content/about.md" ? new Set(existingAbout) : new Set()
    const imageReferences = new Set()
    visit(tree, "imageReference", (node) => imageReferences.add(node.identifier))

    function check(url, kind, line, syntax, wiki = false) {
      if (except.delete(syntax)) return
      const position = { file: item.path, line: item.lineOffset + line, section: "파일" }
      let local
      try {
        local = localReference(url, kind)
      } catch {
        throw new ContentIssue("reference-url", "링크 주소의 인코딩을 확인하세요.", position)
      }
      if (!local) return
      const [path, anchor] = local
      const relative = /^\.{1,2}\//.test(path)
      const key = route(relative ? posix.join(posix.dirname(item.publishedPath), path) : path)
      const short = !path.includes("/") ? names.get(key) : undefined
      const target = path.length
        ? (destinations.get(key) ?? (short?.length === 1 ? short[0] : undefined))
        : item
      if (!target && !anchor && kind !== "image" && (staticRoutes.has(key) || tagRoutes.has(key)))
        return
      if (!target || (kind === "image" && target.kind !== "attachment")) {
        throw new ContentIssue(
          kind === "image" ? "reference-attachment" : "reference-target",
          kind === "image"
            ? "첨부 이미지를 찾을 수 없습니다. 지원 형식의 이미지와 실제 경로를 확인하세요."
            : "내부 링크의 대상을 찾을 수 없습니다. 공개 경로, 문서명 또는 별칭을 확인하세요.",
          position,
        )
      }
      if (anchor && target.kind === "document") {
        const wanted = anchor.startsWith("^")
          ? anchor.slice(1)
          : !path && !wiki
            ? anchor
            : slug(anchor)
        if (!parsed.get(target.path).anchors.has(wanted)) {
          throw new ContentIssue(
            "reference-anchor",
            "링크의 대상 제목 또는 블록 앵커를 확인하세요.",
            position,
          )
        }
      }
    }

    visit(tree, (node) => {
      const pos = node.position?.start
      if (!pos) return
      if (typeof node.url === "string" && ["link", "image", "definition"].includes(node.type)) {
        check(
          node.url,
          node.type === "image" || imageReferences.has(node.identifier) ? "image" : "link",
          pos.line,
        )
      } else if (node.type === "text") {
        const raw = body.slice(pos.offset, node.position.end.offset)
        for (const match of raw.matchAll(wikiReferences)) {
          const name = match[1].trim()
          const extension = /\.(?:jpe?g|png|gif|webp)(?:[?#]|$)/i.test(name)
          check(
            name,
            match[0].startsWith("!") && extension ? "image" : "link",
            pos.line + raw.slice(0, match.index).split("\n").length - 1,
            match[0],
            true,
          )
        }
      }
    })
  }
}
