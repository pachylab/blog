import { JSON_SCHEMA, load } from "js-yaml"

// Parser selection belongs to the caller. Article bytes can supply data only.
export function readContentMarkdown(
  input,
  { delimiters = "---", language = "yaml", parse = yaml } = {},
) {
  const text = (
    typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true }).decode(input)
  ).replace(/^\uFEFF/, "")
  const [open, close] = Array.isArray(delimiters) ? delimiters : [delimiters, delimiters]
  const firstEnd = text.indexOf("\n")
  const first = text.slice(0, firstEnd < 0 ? text.length : firstEnd).trimEnd()
  if (!first.startsWith(open)) return { data: {}, content: text }
  const suffix = first.slice(open.length).trim()
  if (suffix && /^[a-z][a-z0-9_-]*$/i.test(suffix) && suffix !== language) {
    throw new Error("지원하지 않는 frontmatter 언어입니다.")
  }
  if (suffix && suffix !== language) return { data: {}, content: text }
  let start = firstEnd < 0 ? text.length : firstEnd + 1
  const headerStart = start
  while (start < text.length) {
    const newline = text.indexOf("\n", start)
    const end = newline < 0 ? text.length : newline
    if (text.slice(start, end).trimEnd() === close) {
      const data = parse(text.slice(headerStart, start)) ?? {}
      if (typeof data !== "object" || Array.isArray(data))
        throw new Error("frontmatter는 필드가 있는 객체여야 합니다.")
      return { data, content: text.slice(newline < 0 ? end : newline + 1) }
    }
    start = end + 1
  }
  // A thematic break at the start of plain Markdown is not a metadata header.
  if (!suffix && !/^\s*[\w-]+:\s/m.test(text.slice(headerStart))) return { data: {}, content: text }
  throw new Error("frontmatter를 닫는 구분선을 확인하세요.")
}
const yaml = (source) => load(source, { schema: JSON_SCHEMA })
