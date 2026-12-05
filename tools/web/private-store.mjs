import { CmsError } from "./cms-error.mjs"
import { createGitContentStore } from "./git-content-store.mjs"
import { deploymentTarget, productionTarget, repository, repositoryId } from "./targets.mjs"

const branch = "main"
const sha = "[a-f0-9]{40}"
const readObject = new RegExp(
  "^/git/(?:commits/" + sha + "|blobs/" + sha + "|trees/" + sha + "\\?recursive=1)$",
)
const postObjects = new Set(["/git/blobs", "/git/trees", "/git/commits"])

// Only server configuration may select a repository. There is no public fallback.
export function privateRepository(env) {
  if (deploymentTarget(env) !== productionTarget) {
    throw new CmsError(403, "운영 관리자에서만 비공개 저장소를 사용할 수 있습니다.")
  }
  const name = env.PACHYLAB_PRIVATE_REPOSITORY
  const id = Number(env.PACHYLAB_PRIVATE_REPOSITORY_ID)
  const owner = repository.split("/")[0]
  if (
    typeof name !== "string" ||
    !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(name) ||
    name.split("/")[0] !== owner ||
    [".", ".."].includes(name.split("/")[1]) ||
    name.toLowerCase() === repository.toLowerCase() ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    id === repositoryId
  ) {
    throw new CmsError(503, "비공개 저장소 설정을 확인하세요.")
  }
  return Object.freeze({ name, id, root: "/repos/" + name, branch, mode: "draft" })
}

// The caller must supply a verified CMS session identity and its user-scoped API.
// This adapter is not an authentication endpoint and is not connected to the CMS yet.
export async function createPrivateGitStore(api, env, adminId) {
  const target = privateRepository(env)
  if (!Number.isSafeInteger(adminId) || adminId <= 0) {
    throw new CmsError(403, "관리자 인증을 확인하세요.")
  }
  const user = await api("/user")
  if (user?.id !== adminId) throw new CmsError(403, "관리자 계정을 다시 확인하세요.")

  async function assertAccess(write) {
    const repo = await api(target.root)
    if (
      repo?.id !== target.id ||
      repo.full_name !== target.name ||
      repo.private !== true ||
      repo.visibility !== "private" ||
      repo.default_branch !== branch ||
      repo.archived === true ||
      repo.permissions?.pull !== true ||
      (write && repo.permissions?.push !== true)
    ) {
      throw new CmsError(403, "비공개 저장소의 가시성 또는 접근권한을 확인하세요.")
    }
  }

  async function scoped(path, method = "GET", data) {
    if (!path.startsWith(target.root + "/")) {
      throw new CmsError(403, "허용되지 않은 저장소 요청입니다.")
    }
    const relative = path.slice(target.root.length)
    const allowed =
      (method === "GET" &&
        (relative === "/git/ref/heads/" + branch || readObject.test(relative))) ||
      (method === "POST" && postObjects.has(relative)) ||
      (method === "PATCH" &&
        relative === "/git/refs/heads/" + branch &&
        data?.force === false &&
        typeof data.sha === "string" &&
        /^[a-f0-9]{40}$/.test(data.sha))
    if (!allowed) throw new CmsError(403, "허용되지 않은 Git 작업입니다.")
    await assertAccess(method !== "GET")
    return api(path, method, data)
  }

  await assertAccess(false)
  return createGitContentStore(scoped, target, target.root)
}
