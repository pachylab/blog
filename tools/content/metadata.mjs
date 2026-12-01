import { createHash, randomUUID } from "node:crypto"
import { validRoute } from "./registry.mjs"

export const documentTypes = [
  "concept",
  "technical-note",
  "tutorial",
  "experiment",
  "paper-review",
  "research-note",
  "writeup",
  "project",
  "journal",
]
export const researchTemplates = Object.fromEntries(
  Object.entries({
    concept: ["개념 문서", ["정의", "전제와 범위", "예시", "참고문헌"]],
    "technical-note": ["기술 노트", ["문제", "설계와 구현", "검증", "참고문헌"]],
    tutorial: ["실습 안내", ["목표와 준비", "실습", "결과 확인"]],
    experiment: ["실험 보고서", ["가설", "환경과 방법", "관찰 결과", "한계와 다음 실험"]],
    "paper-review": ["논문 분석", ["서지 정보", "연구 질문", "방법과 근거", "한계", "참고문헌"]],
    "research-note": ["연구 노트", ["질문", "관찰과 근거", "다음 단계", "참고문헌"]],
    writeup: ["보안 분석 기록", ["분석 범위", "관찰 결과", "방어와 개선", "참고문헌"]],
    project: ["프로젝트 기록", ["목표", "설계", "진행 기록", "결과와 한계"]],
    journal: ["연구 일지", ["오늘의 작업", "배운 점", "다음 작업"]],
  }).map(([type, [title, sections]]) => [
    type,
    { title, body: sections.map((section) => "## " + section).join("\n\n") + "\n" },
  ]),
)

const editable = new Set([
  "description",
  "type",
  "status",
  "created",
  "published",
  "draft",
  "listing",
  "aliases",
  "series",
  "seriesOrder",
  "references",
  "order",
])
const plain = (value) => value && typeof value === "object" && !Array.isArray(value)
const text = (value, max) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)
function requireField(condition, field) {
  if (!condition) throw new Error("문서 메타데이터의 " + field + " 값을 확인하세요.")
}
function day(value, field) {
  if (value instanceof Date && Number.isFinite(value.getTime()))
    return value.toISOString().slice(0, 10)
  const stamp = typeof value === "string" ? value : ""
  const date = new Date(stamp)
  requireField(
    /^\d{4}-\d{2}-\d{2}$/.test(stamp) &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === stamp,
    field,
  )
  return stamp
}
export function legacyDocumentId(file) {
  return "legacy-" + createHash("sha256").update(file).digest("hex").slice(0, 32)
}
export function validateMetadata(data, { legacy = true } = {}) {
  requireField(plain(data), "frontmatter")
  if (!legacy || data.title !== undefined) requireField(text(data.title, 160), "title")
  if (data.description !== undefined) requireField(text(data.description, 160), "description")
  if (!legacy || data.type !== undefined) requireField(documentTypes.includes(data.type), "type")
  if (data.status !== undefined)
    requireField(["working", "reviewed", "maintained"].includes(data.status), "status")
  for (const field of ["draft", "listing"])
    if (data[field] !== undefined) requireField(typeof data[field] === "boolean", field)
  for (const field of ["created", "modified", "published"])
    if (data[field] != null) day(data[field], field)
  if (data.created && data.modified)
    requireField(day(data.created, "created") <= day(data.modified, "modified"), "modified")
  for (const [field, limit, length] of [
    ["tags", 20, 48],
    ["aliases", 32, 250],
    ["references", 50, 500],
  ]) {
    if (data[field] == null) continue
    const values = data[field]
    requireField(
      Array.isArray(values) &&
        values.length <= limit &&
        values.every((value) => text(value, length)) &&
        new Set(values).size === values.length,
      field,
    )
    if (field === "aliases")
      requireField(
        values.every((value) => validRoute(value.replace(/\/$/, ""))),
        field,
      )
    if (field === "references")
      requireField(
        values.every(
          (value) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^https?:\/\//i.test(value),
        ),
        field,
      )
  }
  for (const field of ["order", "seriesOrder"])
    if (data[field] !== undefined)
      requireField(Number.isSafeInteger(data[field]) && data[field] >= 0, field)
  if (data.series !== undefined) requireField(text(data.series, 120), "series")
  if (data.permalink !== undefined)
    requireField(
      typeof data.permalink === "string" && validRoute(data.permalink.replace(/\/$/, "")),
      "permalink",
    )
  for (const field of ["categoryId", "contentId"])
    if (data[field] !== undefined)
      requireField(
        typeof data[field] === "string" && /^[a-z0-9][a-z0-9-]{0,99}$/.test(data[field]),
        field,
      )
  return data
}

export function editableMetadata(previous = {}, input, { isNew = false, date, file } = {}) {
  const metadata = input.metadata ?? {}
  requireField(plain(metadata), "metadata")
  const data = { ...previous }
  for (const [field, value] of Object.entries(metadata)) {
    requireField(editable.has(field), field)
    if (value === "" || value === null) delete data[field]
    else data[field] = value
  }
  requireField(text(input.title, 160), "title")
  data.title = input.title.trim()
  requireField(
    data.draft !== true && data.draft !== "true",
    "draft (비공개 초안은 브라우저에 보관하세요)",
  )
  requireField(
    Array.isArray(input.tags) &&
      input.tags.length <= 20 &&
      input.tags.every((tag) => text(tag, 48)),
    "tags",
  )
  data.tags = [...new Set(input.tags.map((tag) => tag.trim()))]
  data.created ??= date
  data.modified = date
  if (isNew) data.type ??= "technical-note"
  data.contentId ??= !isNew && file ? legacyDocumentId(file) : randomUUID()
  return validateMetadata(data, { legacy: !isNew })
}
