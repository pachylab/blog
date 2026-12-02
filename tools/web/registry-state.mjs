import { CmsError } from "./cms-error.mjs"
import { parseRegistry, registryPath } from "../content/registry.mjs"

export async function readRegistry(store) {
  const basis = await store.snapshot()
  const entry = basis.entries.get(registryPath)
  if (!entry) throw new CmsError(503, "현재 브랜치의 콘텐츠 레지스트리를 찾을 수 없습니다.")
  const blob = await store.readBlob(entry)
  try {
    return { ...basis, registry: parseRegistry(blob.text), revision: blob.revision }
  } catch {
    throw new CmsError(422, "콘텐츠 구조 설정을 읽을 수 없습니다.")
  }
}
