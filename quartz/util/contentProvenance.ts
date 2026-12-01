import { readFileSync } from "node:fs"
import { isAbsolute, posix } from "node:path"

type OriginFile = {
  kind: "document" | "attachment" | "category"
  sourceId: string
  categoryId: string | null
  physicalPath: string | null
  publishedPath: string
}

type OriginManifest = {
  revision: string
  files: OriginFile[]
}

let manifestPath: string | undefined
let manifest: { revision: string; files: Map<string, OriginFile> } | undefined

export function stagedContentOrigin(relativePath: string | undefined) {
  const selected = process.env.PACHYLAB_CONTENT_ORIGIN_MANIFEST
  if (!selected || !relativePath) return undefined
  if (selected !== manifestPath) {
    const contents = JSON.parse(readFileSync(selected, "utf8")) as OriginManifest
    manifest = {
      revision: contents.revision,
      files: new Map(contents.files.map((entry) => [entry.publishedPath, entry])),
    }
    manifestPath = selected
  }

  const entry = manifest?.files.get(relativePath)
  return entry ? { ...entry, revision: manifest?.revision } : undefined
}

export function repositoryContentPath(relativePath: string) {
  const origin = stagedContentOrigin(relativePath)
  const candidate = process.env.PACHYLAB_CONTENT_ORIGIN_MANIFEST
    ? origin?.physicalPath
    : posix.join("content", relativePath)
  if (
    !candidate ||
    isAbsolute(candidate) ||
    !candidate.startsWith("content/") ||
    posix.normalize(candidate) !== candidate
  ) {
    return undefined
  }
  return candidate
}
