import { maxTemplateFileBytes, mergeTemplates, templatePath } from "../content/templates.mjs"
import { CmsError, safeSha } from "./cms-error.mjs"
import { asContentError } from "./content.mjs"
import { createGitContentStore, isRegularFile } from "./git-content-store.mjs"

export async function readTemplates(store, entries) {
  const entry = entries.get(templatePath)
  if (entry && !isRegularFile(entry))
    throw new CmsError(422, "템플릿 설정이 일반 JSON 파일인지 확인하세요.")
  if (entry?.size > maxTemplateFileBytes)
    throw new CmsError(413, "저장소의 템플릿 설정 파일이 너무 큽니다.")
  const bytes = entry ? (await store.readBlobBytes(entry)).bytes : null
  if (bytes?.length > maxTemplateFileBytes)
    throw new CmsError(413, "저장소의 템플릿 설정 파일이 너무 큽니다.")
  try {
    const overrides = bytes
      ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
      : {}
    return {
      overrides,
      researchTemplates: mergeTemplates(overrides),
      templateRevision: entry?.sha ?? null,
    }
  } catch {
    throw new CmsError(
      422,
      "저장소의 템플릿 설정을 읽을 수 없습니다. JSON 형식과 문서 유형을 확인하세요.",
    )
  }
}

export async function changeTemplate(api, input, target) {
  const { type, title, body, expectedRevision } = input
  if (expectedRevision !== null) safeSha(expectedRevision)
  if (typeof type !== "string") throw new CmsError(400, "수정할 문서 유형을 선택하세요.")
  const store = createGitContentStore(api, target)
  await store.ensureWritable()
  const snapshot = await store.snapshot()
  const current = await readTemplates(store, snapshot.entries)
  if (expectedRevision !== current.templateRevision)
    throw new CmsError(409, "다른 변경이 저장됐습니다. 최신 템플릿을 확인한 뒤 다시 저장하세요.")
  const next = { ...current.overrides, [type]: { title, body } }
  let researchTemplates
  try {
    researchTemplates = mergeTemplates(next)
  } catch (error) {
    throw asContentError(error)
  }
  const previous = current.researchTemplates[type]
  if (previous.title === title && previous.body === body)
    throw new CmsError(400, "변경한 템플릿 내용이 없습니다.")

  const encoded = Buffer.from(JSON.stringify(next, null, 2) + "\n").toString("base64")
  const templateRevision = await store.createBlob(encoded)
  const result = await store.commit(
    snapshot,
    [{ path: templatePath, mode: "100644", type: "blob", sha: templateRevision }],
    "Update " + type + " document template",
  )
  if (result.reviewClosed)
    throw new CmsError(
      422,
      "같은 템플릿의 운영 검토 요청 #" +
        result.review +
        "이 병합 없이 닫혔습니다. GitHub에서 요청을 다시 열거나 템플릿을 수정한 뒤 저장하세요.",
    )
  if (result.review) return result
  return { ...result, templateRevision, researchTemplates }
}
