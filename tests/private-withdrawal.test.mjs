import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { privateDraftService } from "../tools/web/private-drafts.mjs"
import { privateWithdrawal, withdrawnRoutes } from "../tools/web/private-withdrawal.mjs"
import { CmsError } from "../tools/web/cms-error.mjs"
import { gitRoot, repositoryId } from "../tools/web/targets.mjs"
import { fixtureRegistryBlob } from "./helpers/content-registry.mjs"

const hash = (data) => createHash("sha1").update(data).digest("hex")
const blobHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
const source = "content/physical-ai/example.md"
const image = "content/physical-ai/media/example/photo.gif"
const shared = "content/physical-ai/other.md"
const unrelated = "content/physical-ai/media/other/keep.gif"
const original = Buffer.from(
  "---\r\ntitle: Example\r\naliases: [previous-example]\r\n---\r\n\r\n![image](./media/example/photo.gif)\r\n",
)
const gif = Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 44, 0, 0, 0, 0, 1, 0, 1, 0,
  0, 2, 2, 68, 1, 0, 59,
])

function fixture() {
  const registry = fixtureRegistryBlob()
  const events = []
  const privateFiles = new Map()
  const publicFiles = new Map([[registry.entry.path, registry.entry]])
  const blobs = new Map()
  const trees = new Map()
  const commits = new Map()
  let privateHead = hash("private initial")
  let publicHead
  let review
  let time = 1_800_000_000_000
  let corrupt = false
  let badTree = false
  let rules = [
    { type: "pull_request" },
    { type: "deletion" },
    { type: "non_fast_forward" },
    {
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [{ context: "release-check", integration_id: 15368 }],
      },
    },
  ]
  function put(map, path, bytes) {
    const sha = blobHash(bytes)
    blobs.set(sha, Buffer.from(bytes))
    map.set(path, { path, mode: "100644", type: "blob", sha, size: bytes.length })
  }
  function snapshot(files) {
    const entries = new Map(files)
    for (const path of files.keys()) {
      const parts = path.split("/")
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join("/")
        const children = [...files.values()].filter((entry) => entry.path.startsWith(dir + "/"))
        entries.set(dir, {
          path: dir,
          mode: "040000",
          type: "tree",
          sha: hash(JSON.stringify(children)),
        })
      }
    }
    const tree = hash(JSON.stringify([...entries]))
    trees.set(tree, entries)
    return { tree, entries }
  }
  function updatePublic() {
    const { tree } = snapshot(publicFiles)
    publicHead = hash(tree)
    commits.set(publicHead, { tree: { sha: tree }, parents: [], message: "Fixture source" })
  }
  put(publicFiles, source, original)
  put(publicFiles, image, gif)
  put(publicFiles, shared, Buffer.from("---\ntitle: Other\n---\nUnrelated note\n"))
  put(publicFiles, unrelated, gif)
  updatePublic()
  const privateStore = {
    async snapshot() {
      return { head: privateHead, ...snapshot(privateFiles) }
    },
    async readBlobBytes(entry) {
      events.push("private-read")
      return { bytes: corrupt ? Buffer.from("bad") : Buffer.from(blobs.get(entry.sha)) }
    },
    async createBlob(content) {
      events.push("private-blob")
      const bytes = Buffer.from(content, "base64")
      const sha = blobHash(bytes)
      blobs.set(sha, bytes)
      return sha
    },
    async commit(state, files, message) {
      assert.equal(state.head, privateHead)
      events.push(message)
      for (const file of files) put(privateFiles, file.path, blobs.get(file.sha))
      privateHead = hash(privateHead + message)
      return { sha: privateHead }
    },
  }
  const drafts = privateDraftService(privateStore)
  async function publicApi(path, method = "GET", data) {
    if (method !== "GET") events.push("public-" + method + " " + path)
    if (path === gitRoot + "/branches/v4") return { protected: true }
    if (path === gitRoot + "/rules/branches/v4?per_page=100") return rules
    if (path === gitRoot + "/git/ref/heads/v4") return { object: { sha: publicHead } }
    if (path.startsWith(gitRoot + "/git/commits/")) return commits.get(path.split("/").at(-1))
    if (path.startsWith(gitRoot + "/git/trees/")) {
      const tree = trees.get(path.split("/").at(-1).split("?")[0])
      return { tree: [...tree.values()], truncated: false }
    }
    if (path === gitRoot + "/git/blobs/" + registry.entry.sha) return registry.blob
    if (path.startsWith(gitRoot + "/git/blobs/")) {
      return { encoding: "base64", content: blobs.get(path.split("/").at(-1)).toString("base64") }
    }
    if (path === gitRoot + "/git/trees" && method === "POST") {
      const files = new Map(
        [...trees.get(data.base_tree)].filter(([, entry]) => entry.type !== "tree"),
      )
      for (const file of data.tree) {
        assert.equal(file.sha, null)
        files.delete(file.path)
      }
      if (badTree) files.delete(shared)
      return { sha: snapshot(files).tree }
    }
    if (path === gitRoot + "/git/commits" && method === "POST") {
      const sha = hash(JSON.stringify(data))
      commits.set(sha, {
        tree: { sha: data.tree },
        parents: data.parents.map((sha) => ({ sha })),
        message: data.message,
      })
      return { sha }
    }
    if (path.startsWith(gitRoot + "/pulls?")) return review ? [review] : []
    if (path.startsWith(gitRoot + "/git/ref/heads/codex/publish/")) {
      throw new CmsError(404, "Fixture review not found")
    }
    if (path === gitRoot + "/git/refs" && method === "POST") {
      return { ref: data.ref, object: { sha: data.sha } }
    }
    if (path === gitRoot + "/pulls" && method === "POST") {
      const sha = [...commits.keys()].at(-1)
      review = {
        number: 11,
        state: "open",
        head: { sha, ref: data.head, repo: { id: repositoryId } },
        base: { ref: "v4", repo: { id: repositoryId } },
      }
      return review
    }
    assert.fail("Unexpected Git API request: " + method + " " + path)
  }
  const service = privateWithdrawal({
    publicApi,
    privateStore,
    drafts,
    key: Buffer.alloc(32, 5),
    actor: 1,
    binding: "a".repeat(64),
    now: () => time,
  })
  const input = { path: source, revision: blobHash(original) }
  return {
    service,
    input,
    publicApi,
    drafts,
    privateFiles,
    events,
    writes: () => events.filter((event) => event.startsWith("public-")),
    approve: (plan) => ({ ...input, approval: plan.approval, confirmWithdrawal: true }),
    reference: (link) => {
      put(publicFiles, shared, Buffer.from("---\ntitle: Other\n---\n" + link))
      updatePublic()
    },
    advance: () => {
      time += 300_000
    },
    disableRules: () => {
      rules = []
    },
    corrupt: () => {
      corrupt = true
    },
    badTree: () => {
      badTree = true
    },
    merge: () => {
      publicHead = review.head.sha
    },
  }
}

test("withdrawal backs up and verifies the draft before creating an exact manual deletion PR", async () => {
  const f = fixture()
  const plan = await f.service.prepare(f.input)
  assert.deepEqual(f.events, [])
  assert.deepEqual(
    plan.files.map((file) => file.path),
    [source, image],
  )
  const result = await f.service.withdraw(f.approve(plan))
  assert.equal(result.autoMerge, "manual")
  assert.equal(result.review, 11)
  const firstPublicWrite = f.events.findIndex((event) => event.startsWith("public-"))
  assert.ok(firstPublicWrite > f.events.indexOf("Save private draft"))
  assert.ok(f.events.slice(0, firstPublicWrite).includes("Archive public document"))
  assert.ok(f.events[firstPublicWrite - 1] === "private-read")
  const draft = await f.drafts.open(result.privateId)
  assert.equal(draft.title, "Example")
  assert.equal(draft.attachments.length, 1)
  assert.ok([...f.privateFiles.keys()].some((path) => path.endsWith("/original.md")))
  await assert.rejects(withdrawnRoutes(f.publicApi, result), { status: 409 })
  f.merge()
  const routes = await withdrawnRoutes(f.publicApi, result)
  assert.ok(routes.includes("/blog/physical-ai/example"))
  assert.ok(routes.includes("/blog/previous-example"))
  assert.ok(routes.includes("/blog/physical-ai/media/example/photo.gif"))
  assert.equal(
    f.writes().some((event) => event.includes("PATCH")),
    false,
  )
})

test("withdrawal blocks shared image references and incoming document links", async () => {
  for (const link of [
    "![shared](./media/example/photo.gif)",
    "[[photo.gif]]",
    "[article](/blog/previous-example.html)",
  ]) {
    const f = fixture()
    f.reference(link)
    await assert.rejects(f.service.prepare(f.input), { status: 409 })
    assert.deepEqual(f.events, [])
  }
})

test("withdrawal requires fresh approval, current public head and protection rules", async () => {
  const f = fixture()
  const plan = await f.service.prepare(f.input)
  await assert.rejects(f.service.withdraw({ ...f.approve(plan), confirmWithdrawal: false }), {
    status: 400,
  })
  f.reference("A harmless public change")
  await assert.rejects(f.service.withdraw(f.approve(plan)), { status: 409 })
  const newer = await f.service.prepare(f.input)
  f.advance()
  await assert.rejects(f.service.withdraw(f.approve(newer)), { status: 409 })
  f.disableRules()
  await assert.rejects(f.service.prepare(f.input), { status: 409 })
  assert.deepEqual(f.events, [])
})

test("backup corruption prevents any public repository writes", async () => {
  const f = fixture()
  const plan = await f.service.prepare(f.input)
  f.corrupt()
  await assert.rejects(f.service.withdraw(f.approve(plan)), { status: 422 })
  assert.deepEqual(f.writes(), [])
})

test("an unexpected deletion tree cannot create a public commit or PR", async () => {
  const f = fixture()
  const plan = await f.service.prepare(f.input)
  f.badTree()
  await assert.rejects(f.service.withdraw(f.approve(plan)), { status: 409 })
  assert.deepEqual(f.writes(), ["public-POST " + gitRoot + "/git/trees"])
})
