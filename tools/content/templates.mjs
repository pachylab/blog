import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { join } from "node:path"
import { documentTypes, researchTemplates } from "./metadata.mjs"
import { ContentIssue, validateAuthorMarkdown } from "./validate.mjs"

export const templatePath = "content-templates.json"
export const maxTemplateFileBytes = 3_000_000

export function validateTemplate(type, value) {
  if (!documentTypes.includes(type))
    throw new ContentIssue("type", "목록에 있는 문서 유형을 선택하세요.")
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).some((key) => !["title", "body"].includes(key))
  )
    throw new ContentIssue("template", "템플릿에는 기본 제목과 Markdown 본문을 입력하세요.")
  const { title, body } = value
  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 160 ||
    !title.isWellFormed() ||
    /[\u0000-\u001f\u007f]/.test(title)
  )
    throw new ContentIssue("title", "기본 제목을 한 줄로 160자 이내로 입력하세요.")
  if (typeof body !== "string" || !body.trim())
    throw new ContentIssue("body", "템플릿에 삽입할 Markdown 본문을 입력하세요.")
  validateAuthorMarkdown(body, { file: type })
  return { title, body }
}

export function mergeTemplates(overrides) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides))
    throw new ContentIssue("template", "문서 유형별 템플릿 설정을 확인하세요.")
  if (Buffer.byteLength(JSON.stringify(overrides, null, 2) + "\n") > maxTemplateFileBytes)
    throw new ContentIssue("size", "전체 템플릿은 3 MB까지 저장할 수 있습니다.", { status: 413 })
  const templates = { ...researchTemplates }
  for (const [type, value] of Object.entries(overrides))
    templates[type] = validateTemplate(type, value)
  return templates
}

export async function readCheckoutTemplates(root = process.cwd()) {
  let file
  try {
    file = await open(
      join(root, templatePath),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
  } catch (error) {
    if (error.code === "ENOENT") return mergeTemplates({})
    throw error
  }
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > maxTemplateFileBytes)
      throw new ContentIssue("template", "템플릿 설정 파일의 형식과 크기를 확인하세요.")
    return mergeTemplates(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await file.readFile())),
    )
  } finally {
    await file.close()
  }
}
