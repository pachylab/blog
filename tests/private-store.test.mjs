import assert from "node:assert/strict"
import { test } from "node:test"
import { createPrivateGitStore, privateRepository } from "../tools/web/private-store.mjs"
import { createGitContentStore } from "../tools/web/git-content-store.mjs"
import { gitRoot, productionTarget } from "../tools/web/targets.mjs"

const env = {
  PACHYLAB_CMS_MODE: "production",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "v4",
  PACHYLAB_PRIVATE_REPOSITORY: "pachylab/fixture-private",
  PACHYLAB_PRIVATE_REPOSITORY_ID: "101",
}
const root = "/repos/" + env.PACHYLAB_PRIVATE_REPOSITORY
const head = "a".repeat(40)
const tree = "b".repeat(40)
const blob = "c".repeat(40)
const next = "d".repeat(40)
const actor = 123

function fixture(overrides = {}) {
  const calls = []
  const repo = {
    id: 101,
    full_name: env.PACHYLAB_PRIVATE_REPOSITORY,
    private: true,
    visibility: "private",
    default_branch: "main",
    archived: false,
    permissions: { pull: true, push: true },
    ...overrides,
  }
  async function api(path, method = "GET", data) {
    calls.push({ path, method, data })
    if (path === "/user") return { id: actor }
    if (path === root) return repo
    if (path === root + "/git/ref/heads/main") return { object: { sha: head } }
    if (path === root + "/git/commits/" + head) return { tree: { sha: tree } }
    if (path === root + "/git/trees/" + tree + "?recursive=1") {
      return {
        truncated: false,
        tree: [{ path: "note.md", sha: blob, mode: "100644", type: "blob" }],
      }
    }
    if (path === root + "/git/blobs/" + blob) {
      return { encoding: "base64", content: Buffer.from("fixture").toString("base64") }
    }
    if (path === root + "/git/blobs" && method === "POST") return { sha: blob }
    if (path === root + "/git/trees" && method === "POST") return { sha: tree }
    if (path === root + "/git/commits" && method === "POST") return { sha: next }
    if (path === root + "/git/refs/heads/main" && method === "PATCH") return {}
    throw new Error("Unexpected fixture API route")
  }
  return { api, calls, repo }
}

test("private storage configuration rejects missing, public and preview targets", () => {
  for (const overrides of [
    { PACHYLAB_PRIVATE_REPOSITORY: undefined },
    { PACHYLAB_PRIVATE_REPOSITORY_ID: undefined },
    { PACHYLAB_PRIVATE_REPOSITORY: "pachylab/blog" },
    { PACHYLAB_PRIVATE_REPOSITORY: "other/fixture" },
    { PACHYLAB_PRIVATE_REPOSITORY: "pachylab/.." },
    { VERCEL_ENV: "preview" },
    { VERCEL_GIT_COMMIT_REF: "codex/mvp" },
  ]) {
    assert.throws(() => privateRepository({ ...env, ...overrides }))
  }
  assert.equal(privateRepository(env).root, root)
  assert.throws(() => createGitContentStore(() => {}, productionTarget, root))
})

test("private Git requests never use public paths and updates are non-force", async () => {
  const { api, calls } = fixture()
  const store = await createPrivateGitStore(api, env, actor)
  const state = await store.snapshot()
  assert.equal(state.head, head)
  const file = state.entries.get("note.md")
  assert.equal((await store.readBlob(file)).text, "fixture")
  assert.equal(await store.createBlob("fixture", "utf-8"), blob)
  assert.deepEqual(await store.commit(state, [file], "Fixture"), { sha: next })
  const publicCalls = calls.filter(({ path }) => path === gitRoot || path.startsWith(gitRoot + "/"))
  assert.equal(publicCalls.length, 0)
  assert.deepEqual(calls.at(-1), {
    path: root + "/git/refs/heads/main",
    method: "PATCH",
    data: { sha: next, force: false },
  })
})

test("private access rejects invalid identity, metadata and permissions", async () => {
  const wrongUser = fixture()
  const wrongIdentity = createPrivateGitStore(wrongUser.api, env, actor + 1)
  await assert.rejects(wrongIdentity, { status: 403 })
  assert.equal(wrongUser.calls.length, 1)
  for (const overrides of [
    { id: 102 },
    { full_name: "pachylab/another" },
    { private: false },
    { visibility: "public" },
    { default_branch: "other" },
    { archived: true },
    { permissions: { pull: false, push: true } },
  ]) {
    const { api, calls } = fixture(overrides)
    await assert.rejects(createPrivateGitStore(api, env, actor), { status: 403 })
    assert.equal(
      calls.some(({ path }) => path.includes("/git/")),
      false,
    )
  }
})

test("private writes recheck permissions and reads recheck visibility", async () => {
  const { api, calls, repo } = fixture()
  const store = await createPrivateGitStore(api, env, actor)
  repo.permissions.push = false
  await assert.rejects(store.createBlob("fixture", "utf-8"), { status: 403 })
  assert.equal(
    calls.some(({ method }) => method === "POST"),
    false,
  )
  repo.visibility = "public"
  await assert.rejects(store.snapshot(), { status: 403 })
  assert.equal(
    calls.some(({ path }) => path.includes("/git/")),
    false,
  )
})

test("private provider failure never falls back to the public repository", async () => {
  const calls = []
  const failure = new Error("fixture unavailable")
  const api = async (path) => {
    calls.push(path)
    if (path === "/user") return { id: actor }
    throw failure
  }
  await assert.rejects(createPrivateGitStore(api, env, actor), failure)
  assert.deepEqual(calls, ["/user", root])
})
