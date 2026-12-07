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

// A scoped API is supplied only by a trusted server-side repository adapter.
// The production review implementation is intentionally confined to the public store.
export function createGitContentStore(api, target, root = gitRoot) {
  if (target.mode === "production" && root !== gitRoot) {
    throw new CmsError(403, "운영 검토는 공개 저장소에서만 사용할 수 있습니다.")
  }
  async function snapshot() {
    const reference = await api(root + "/git/ref/heads/" + target.branch)
    return snapshotAt(reference.object?.sha)
  }

  async function snapshotAt(revision) {
    const head = safeSha(revision)
    const commit = await api(root + "/git/commits/" + head)
    return { head, ...(await snapshotTree(commit.tree?.sha)) }
  }

  async function snapshotTree(revision) {
    const tree = safeSha(revision)
    const { tree: entries, truncated } = await api(root + "/git/trees/" + tree + "?recursive=1")
    if (truncated || !Array.isArray(entries)) {
      throw new CmsError(503, "저장소 목록 전체를 읽을 수 없습니다.")
    }
    return { tree, entries: new Map(entries.map((entry) => [entry.path, entry])) }
  }

  async function readBlobBytes(entry) {
    if (!isRegularFile(entry)) throw new CmsError(404, "Markdown 글을 찾을 수 없습니다.")
    const revision = safeSha(entry.sha)
    const blob = await api(root + "/git/blobs/" + revision)
    if (blob.encoding !== "base64") throw new CmsError(422, "Markdown 형식을 읽을 수 없습니다.")
    return { revision, bytes: Buffer.from(blob.content, "base64") }
  }

  async function readBlob(entry) {
    const { revision, bytes } = await readBlobBytes(entry)
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return { revision, text }
  }

  async function createBlob(content, encoding = "base64") {
    return safeSha((await api(root + "/git/blobs", "POST", { content, encoding })).sha)
  }

  async function ensureWritable() {
    if (target.mode !== "production") return
    const live = await api(root + "/branches/" + target.branch)
    if (live.protected !== true) {
      throw new CmsError(403, "운영 브랜치의 보호 규칙을 먼저 적용하세요.")
    }
  }

  async function commit({ head, tree }, files, message, { automatic = false, validateTree } = {}) {
    const newTree = safeSha(
      (await api(root + "/git/trees", "POST", { base_tree: tree, tree: files })).sha,
    )
    if (validateTree) await validateTree(await snapshotTree(newTree))
    const change = { message, tree: newTree, parents: [head] }
    if (target.mode === "production") return requestReview(api, target, change, { automatic })

    const sha = safeSha((await api(root + "/git/commits", "POST", change)).sha)
    try {
      await api(root + "/git/refs/heads/" + target.branch, "PATCH", { sha, force: false })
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

  return { snapshot, snapshotAt, readBlob, readBlobBytes, createBlob, ensureWritable, commit }
}
