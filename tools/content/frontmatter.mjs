import { dump, JSON_SCHEMA, load } from "js-yaml"
import { ContentIssue } from "./issue.mjs"

// Parser selection belongs to the caller. Article bytes can supply data only.
export function readContentMarkdown(
  input,
  { delimiters = "---", language = "yaml", parse = yaml, file } = {},
) {
  const issue = (message, line) =>
    new ContentIssue("frontmatter", message, { file, line, section: "frontmatter" })
  let text
  try {
    text = (
      typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true }).decode(input)
    ).replace(/^\uFEFF/, "")
  } catch (error) {
    if (error.code !== "ERR_ENCODING_INVALID_ENCODED_DATA") throw error
    throw issue("문서를 UTF-8로 저장하세요.", 1)
  }
  const [open, close] = Array.isArray(delimiters) ? delimiters : [delimiters, delimiters]
  const firstEnd = text.indexOf("\n")
  const first = text.slice(0, firstEnd < 0 ? text.length : firstEnd).trimEnd()
  if (!first.startsWith(open)) return { data: {}, content: text }
  const suffix = first.slice(open.length).trim()
  if (suffix && /^[a-z][a-z0-9_-]*$/i.test(suffix) && suffix !== language) {
    throw issue("지원하지 않는 메타데이터 형식입니다. YAML 구분선을 사용하세요.", 1)
  }
  if (suffix && suffix !== language) return { data: {}, content: text }
  let start = firstEnd < 0 ? text.length : firstEnd + 1
  const headerStart = start
  while (start < text.length) {
    const newline = text.indexOf("\n", start)
    const end = newline < 0 ? text.length : newline
    if (text.slice(start, end).trimEnd() === close) {
      let data
      try {
        data = parse(text.slice(headerStart, start)) ?? {}
      } catch (error) {
        if (error.name !== "YAMLException" && !(error instanceof SyntaxError)) throw error
        throw issue(
          "메타데이터를 읽을 수 없습니다. YAML의 들여쓰기와 필드 값을 확인하세요.",
          (error.mark?.line ?? 0) + 2,
        )
      }
      if (typeof data !== "object" || Array.isArray(data))
        throw issue("메타데이터에는 이름과 값을 가진 필드를 입력하세요.", 2)
      return { data, content: text.slice(newline < 0 ? end : newline + 1) }
    }
    start = end + 1
  }
  // A thematic break at the start of plain Markdown is not a metadata header.
  if (!suffix && !/^\s*[\w-]+:\s/m.test(text.slice(headerStart))) return { data: {}, content: text }
  throw issue("메타데이터 끝에 닫는 구분선을 넣으세요.", 1)
}
const yaml = (source) => load(source, { schema: JSON_SCHEMA })

export function serializeContentMarkdown(data, body) {
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof body !== "string") {
    throw new TypeError("Invalid Markdown document")
  }
  // Only the metadata envelope is generated. The submitted body starts at the next byte.
  return "---\n" + dump(data, { schema: JSON_SCHEMA, lineWidth: -1 }) + "---\n" + body
}
