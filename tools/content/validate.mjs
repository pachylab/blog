import { ContentIssue } from "./issue.mjs"
export { ContentIssue } from "./issue.mjs"
import { visit } from "unist-util-visit"
import { parser } from "../web/markdown.mjs"

export const maxDocumentBytes = 250_000

export function validateAuthorMarkdown(body, { file, lineOffset } = {}) {
  if (typeof body !== "string" || !body.isWellFormed() || body.includes("\0")) {
    throw new ContentIssue("encoding", "본문을 유효한 UTF-8 텍스트로 입력하세요.", { file })
  }
  if (new TextEncoder().encode(body).length > maxDocumentBytes) {
    throw new ContentIssue(
      "size",
      "본문은 250,000바이트까지 저장할 수 있습니다. 긴 글은 나누어 저장하세요.",
      { file, status: 413 },
    )
  }
  const tree = parser.parse(body)
  visit(tree, (node) => {
    const line = node.position?.start.line
    const location =
      lineOffset === undefined
        ? { file, line }
        : { file, line: line === undefined ? undefined : line + lineOffset, section: "파일" }
    if (node.type === "html") {
      throw new ContentIssue(
        "html",
        "HTML 태그 대신 Markdown을 사용하세요. 코드 예시는 코드 블록 안에 넣으세요.",
        location,
      )
    }
    if (typeof node.url !== "string") return
    let protocol
    try {
      protocol = new URL(node.url, "https://pachylab.github.io/blog/").protocol
    } catch {
      throw new ContentIssue(
        "link",
        "링크 주소를 읽을 수 없습니다. 경로나 URL 표기를 확인하세요.",
        location,
      )
    }
    const allowed = node.type === "image" ? ["http:", "https:"] : ["http:", "https:", "mailto:"]
    if (!allowed.includes(protocol)) {
      throw new ContentIssue(
        "protocol",
        "허용되지 않은 링크 프로토콜입니다. 상대 경로, HTTP(S) 또는 이메일 링크를 사용하세요.",
        location,
      )
    }
  })
  return body
}
