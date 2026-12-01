import { format } from "prettier/standalone"
import remarkFrontmatter from "remark-frontmatter"
import { contentOptions } from "../prettier.config.mjs"
import { ContentValidationError } from "./web/cms-error.mjs"
import { parser } from "./web/markdown.mjs"

const documentParser = parser().use(remarkFrontmatter)

function documentStructure(source) {
  return JSON.stringify(documentParser.parse(source), function (key, value) {
    if (key === "position") return undefined
    if (key === "value" && this.type === "text") return value.replace(/[ \t]+/g, " ")
    return value
  })
}

export async function formatContentMarkdown(source) {
  const input = source.replace(/\r\n?/g, "\n")
  let normalized
  try {
    normalized = await format(input, contentOptions)
    if (input === normalized) return normalized
    if (
      documentStructure(input) === documentStructure(normalized) &&
      (await format(normalized, contentOptions)) === normalized
    ) {
      return normalized
    }
  } catch {
    throw new ContentValidationError(
      422,
      "Markdown 서식을 적용할 수 없습니다. 본문과 frontmatter를 확인하세요.",
    )
  }
  throw new ContentValidationError(
    422,
    "자동 서식이 본문 구조나 내용을 바꿉니다. Markdown 원문을 확인한 뒤 다시 저장하세요.",
  )
}
