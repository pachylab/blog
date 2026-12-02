import { CmsError, safeSha } from "./cms-error.mjs"
import { requestReview } from "./review.mjs"
import { gitRoot } from "./targets.mjs"

export function isRegularFile(entry) {
  return entry && entry.type === "blob" && entry.mode === "100644"
}

export function assertTreeParents(file, entries) {
  const pieces = file.split("/")
  for (let length = 1; length < pieces.length; length++) {
    const entry = entries.get(pieces.slice(0, length).join("/"))
    if (entry && entry.type !== "tree") {
      throw new CmsError(409, "대상 경로에 일반 폴더가 아닌 항목이 있습니다.")
    }
  }
}

export function createGitContentStore(api, target) {
  async function snapshot() {
    const reference = await api(gitRoot + "/git/ref/heads/" + target.branch)
    const head = safeSha(reference.object?.sha)
    const commit = await api(gitRoot + "/git/commits/" + head)
    const tree = safeSha(commit.tree?.sha)
    const { tree: entries, truncated } = await api(gitRoot + "/git/trees/" + tree + "?recursive=1")
    if (truncated || !Array.isArray(entries)) {
      throw new CmsError(503, "저장소 목록 전체를 읽을 수 없습니다.")
    }
    return { head, tree, entries: new Map(entries.map((entry) => [entry.path, entry])) }
  }

  async function readBlobBytes(entry) {
    if (!isRegularFile(entry)) throw new CmsError(404, "Markdown 글을 찾을 수 없습니다.")
    const revision = safeSha(entry.sha)
    const blob = await api(gitRoot + "/git/blobs/" + revision)
    if (blob.encoding !== "base64") throw new CmsError(422, "Markdown 형식을 읽을 수 없습니다.")
    return { revision, bytes: Buffer.from(blob.content, "base64") }
  }

  async function readBlob(entry) {
    const { revision, bytes } = await readBlobBytes(entry)
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return { revision, text }
  }

  async function createBlob(content, encoding = "base64") {
    return safeSha((await api(gitRoot + "/git/blobs", "POST", { content, encoding })).sha)
  }

  async function ensureWritable() {
    if (target.mode !== "production") return
    const live = await api(gitRoot + "/branches/" + target.branch)
    if (live.protected !== true) {
      throw new CmsError(403, "운영 브랜치의 보호 규칙을 먼저 적용하세요.")
    }
  }

  async function commit({ head, tree }, files, message, { automatic = false } = {}) {
    const newTree = safeSha(
      (await api(gitRoot + "/git/trees", "POST", { base_tree: tree, tree: files })).sha,
    )
    const change = { message, tree: newTree, parents: [head] }
    if (target.mode === "production") return requestReview(api, target, change, { automatic })

    const sha = safeSha((await api(gitRoot + "/git/commits", "POST", change)).sha)
    try {
      await api(gitRoot + "/git/refs/heads/" + target.branch, "PATCH", { sha, force: false })
    } catch (error) {
      if ([409, 422].includes(error.status)) {
        throw new CmsError(
          409,
          "저장 중 브랜치가 업데이트됐습니다. 글을 보관한 뒤 다시 시도하세요.",
        )
      }
      throw error
    }
    return { sha }
  }

  return { snapshot, readBlob, readBlobBytes, createBlob, ensureWritable, commit }
}
