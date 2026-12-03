import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { CmsError } from "../tools/web/cms-error.mjs"
import {
  deletePrivateNote,
  draftBranch,
  hiddenMarkdown,
  hiddenNoteRoutes,
  listPrivateNotes,
  openPrivateNote,
  savePrivateNote,
  unpublishPrivateNote,
} from "../tools/web/private-notes.mjs"
import { publish } from "../tools/web/content.mjs"
import { readContentMarkdown } from "../tools/content/frontmatter.mjs"
import { gitRoot, productionTarget, repositoryId } from "../tools/web/targets.mjs"
import { fixtureRegistryBlob } from "./helpers/content-registry.mjs"

const id = "d7eabfe0-57c0-4b2c-bf48-3f0b2d323b45"
const root = "private-notes/" + id
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgCrn3HwAD5AI8m8jpWgAAAABJRU5ErkJggg=="
const hash = (value) => createHash("sha1").update(JSON.stringify(value)).digest("hex")
const publicHead = "a".repeat(40)
const publicTree = "b".repeat(40)
const registry = fixtureRegistryBlob()
const payload = {
  privateId: id,
  visibility: "private",
  acknowledgePublicGitHub: true,
  title: "Unpublished",
  category: "physical-ai",
  slug: "test",
  tags: [],
  markdown: "첫 줄\r\n두 번째 줄\n",
  images: [png],
}

const gitBlobSha = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
const linkedPath = "content/physical-ai/test.md"
const original = "---\ntitle: Original\ncontentId: doc-original\n---\n원본\r\n"
const originalSha = gitBlobSha(Buffer.from(original))
const mediaPath = "content/physical-ai/media/test/existing.png"
const mediaSha = gitBlobSha(Buffer.from(png, "base64"))

function fixture({ linked = false } = {}) {
  const blobs = new Map([[registry.entry.sha, registry.blob.content]])
  const trees = new Map()
  const commits = new Map()
  const writes = []
  let publicCurrent = publicHead
  let publicCurrentTree = publicTree
  let review
  let reviewRef
  let proposed
  const publicEntries = [registry.entry]
  if (linked) {
    blobs.set(originalSha, Buffer.from(original).toString("base64"))
    blobs.set(mediaSha, png)
    publicEntries.push(
      {
        path: linkedPath,
        mode: "100644",
        type: "blob",
        sha: originalSha,
        size: Buffer.byteLength(original),
      },
      {
        path: mediaPath,
        mode: "100644",
        type: "blob",
        sha: mediaSha,
        size: Buffer.from(png, "base64").length,
      },
    )
  }
  let current
  let reject = false
  function tree(entries) {
    const rows = [...entries]
    const folders = new Set(["private-notes"])
    for (const entry of rows) {
      const parts = entry.path.split("/")
      for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"))
    }
    for (const path of folders) {
      rows.push({
        path,
        type: "tree",
        mode: "040000",
        sha: hash(entries.filter((entry) => entry.path.startsWith(path + "/"))),
      })
    }
    const sha = hash(rows)
    trees.set(sha, rows)
    return sha
  }
  const first = tree([])
  current = hash(first)
  commits.set(current, first)
  async function api(path, method = "GET", data) {
    if (method !== "GET") writes.push({ path, method })
    if (path === gitRoot + "/git/ref/heads/" + draftBranch) return { object: { sha: current } }
    if (path === gitRoot + "/branches/v4") return { protected: true }
    if (path === gitRoot)
      return { id: repositoryId, full_name: "pachylab/blog", allow_auto_merge: false }
    if (path === gitRoot + "/git/ref/heads/v4") return { object: { sha: publicCurrent } }
    if (path === gitRoot + "/git/commits/" + publicHead) return { tree: { sha: publicTree } }
    if (path === gitRoot + "/git/trees/" + publicTree + "?recursive=1") {
      return { tree: publicEntries, truncated: false }
    }
    if (path.startsWith(gitRoot + "/pulls?")) return review ? [review] : []
    if (path.startsWith(gitRoot + "/git/ref/heads/codex/publish/")) {
      if (!reviewRef || path !== gitRoot + "/git/ref/heads/" + reviewRef)
        throw new CmsError(404, "Ref missing")
      return { object: { sha: proposed } }
    }
    if (path === gitRoot + "/git/refs" && method === "POST") {
      reviewRef = data.ref.slice("refs/heads/".length)
      return {}
    }
    if (path === gitRoot + "/pulls" && method === "POST") {
      review = {
        number: 9,
        state: "open",
        head: { ref: data.head, sha: proposed, repo: { id: repositoryId } },
        base: { ref: "v4", repo: { id: repositoryId } },
      }
      return review
    }
    if (path.startsWith(gitRoot + "/git/commits/")) {
      const commit = commits.get(path.split("/").at(-1))
      return typeof commit === "string"
        ? { tree: { sha: commit } }
        : { tree: { sha: commit.tree }, parents: commit.parents.map((sha) => ({ sha })) }
    }
    if (path.startsWith(gitRoot + "/git/trees/")) {
      return { tree: trees.get(path.split("/").at(-1).split("?")[0]), truncated: false }
    }
    if (path.startsWith(gitRoot + "/git/blobs/")) {
      return { encoding: "base64", content: blobs.get(path.split("/").at(-1)) }
    }
    if (path === gitRoot + "/git/blobs") {
      const sha = gitBlobSha(Buffer.from(data.content, "base64"))
      blobs.set(sha, data.content)
      return { sha }
    }
    if (path === gitRoot + "/git/trees") {
      const entries = new Map(
        (data.base_tree === publicTree ? publicEntries : trees.get(data.base_tree))
          .filter((entry) => entry.type === "blob")
          .map((entry) => [entry.path, entry]),
      )
      for (const file of data.tree) {
        if (data.base_tree === publicCurrentTree) assert.equal(file.path, linkedPath)
        else assert.ok(file.path.startsWith(root + "/"))
        if (file.sha === null) entries.delete(file.path)
        else
          entries.set(file.path, {
            ...file,
            size: Buffer.from(blobs.get(file.sha), "base64").length,
          })
      }
      return { sha: tree([...entries.values()]) }
    }
    if (path === gitRoot + "/git/commits") {
      const sha = hash(data)
      if (data.parents[0] === publicCurrent) {
        proposed = sha
        commits.set(sha, data)
      } else {
        assert.deepEqual(data.parents, [current])
        commits.set(sha, data.tree)
      }
      return { sha }
    }
    if (path === gitRoot + "/git/refs/heads/" + draftBranch) {
      assert.equal(method, "PATCH")
      assert.equal(data.force, false)
      if (reject) throw new CmsError(409, "Concurrent update")
      current = data.sha
      return {}
    }
    assert.fail(method + " " + path)
  }
  return {
    api,
    writes,
    mergeReview: () => {
      publicCurrent = proposed
      publicCurrentTree = commits.get(proposed).tree
      review = null
      reviewRef = null
    },
    reject: () => {
      reject = true
    },
  }
}

test("unpublished draft round trips Markdown and original attachment on the dedicated branch", async () => {
  const f = fixture()
  const saved = await savePrivateNote(f.api, payload, 100)
  assert.equal(saved.id, id)
  assert.equal((await listPrivateNotes(f.api))[0].revision, saved.revision)
  const opened = await openPrivateNote(f.api, id)
  assert.equal(opened.markdown, payload.markdown)
  assert.equal(opened.attachments[0].bytes, png)
  assert.equal(opened.privateRevision, saved.revision)
  assert.equal(opened.visibility, "private")
  assert.equal(f.writes.filter((write) => write.method === "PATCH").length, 1)
  assert.ok(!f.writes.some((write) => write.path.includes("/heads/v4")))
  const next = await savePrivateNote(
    f.api,
    { ...payload, privateRevision: saved.revision, images: [] },
    200,
  )
  assert.notEqual(next.revision, saved.revision)
  assert.deepEqual((await openPrivateNote(f.api, id)).attachments, [])
  await assert.rejects(savePrivateNote(f.api, { ...payload, privateRevision: saved.revision }), {
    status: 409,
  })
  await deletePrivateNote(f.api, { privateId: id, privateRevision: next.revision })
  assert.deepEqual(await listPrivateNotes(f.api), [])
})

test("invalid scope and unacknowledged public GitHub save make no Git writes", async () => {
  const f = fixture()
  for (const input of [
    { ...payload, privateId: "../v4" },
    { ...payload, visibility: "public" },
    { ...payload, acknowledgePublicGitHub: false },
  ]) {
    await assert.rejects(savePrivateNote(f.api, input), { status: 400 })
  }
  assert.deepEqual(f.writes, [])
})

test("concurrent ref update does not replace the stored draft", async () => {
  const f = fixture()
  const saved = await savePrivateNote(f.api, payload, 100)
  f.reject()
  await assert.rejects(
    savePrivateNote(
      f.api,
      { ...payload, privateRevision: saved.revision, markdown: "replacement" },
      200,
    ),
    { status: 409 },
  )
  assert.equal((await openPrivateNote(f.api, id)).markdown, payload.markdown)
})

test("archive first, withdraw the exact public version, and restore the same URL", async () => {
  const f = fixture({ linked: true })
  const input = { ...payload, path: linkedPath, revision: originalSha, images: [] }
  const saved = await savePrivateNote(f.api, input, 100)
  assert.equal((await openPrivateNote(f.api, id)).revision, originalSha)
  const request = { privateId: id, privateRevision: saved.revision, confirmUnpublish: true }
  await assert.rejects(unpublishPrivateNote(f.api, { ...request, confirmUnpublish: false }), {
    status: 400,
  })
  await assert.rejects(unpublishPrivateNote(f.api, { ...request, privateRevision: originalSha }), {
    status: 409,
  })
  const result = await unpublishPrivateNote(f.api, request)
  assert.equal(result.path, linkedPath)
  assert.equal(result.intent, "unpublish")
  assert.equal(result.review, 9)
  assert.equal(result.autoMerge, "disabled")
  assert.equal(
    result.revision,
    gitBlobSha(Buffer.from(hiddenMarkdown(readContentMarkdown(original)))),
  )
  f.mergeReview()
  const draft = await openPrivateNote(f.api, id)
  assert.equal(draft.revision, result.revision)
  assert.equal(draft.hidden, true)
  assert.equal(draft.markdown, payload.markdown)
  assert.deepEqual(await hiddenNoteRoutes(f.api, linkedPath, result.revision), [
    "/blog/physical-ai/test",
  ])
  assert.equal((await unpublishPrivateNote(f.api, request)).review, undefined)
  const restored = await publish(
    f.api,
    { ...input, visibility: "public", restorePrivate: true, revision: draft.revision },
    Date.parse("2026-12-03T00:00:00Z"),
    productionTarget,
  )
  assert.equal(restored.path, linkedPath)
  assert.equal(restored.route, result.route)
  f.mergeReview()
  await assert.rejects(hiddenNoteRoutes(f.api, linkedPath, result.revision), { status: 409 })
})

test("withdrawal cannot change a public note without a matching saved archive", async () => {
  const f = fixture({ linked: true })
  const request = { privateId: id, privateRevision: originalSha, confirmUnpublish: true }
  await assert.rejects(unpublishPrivateNote(f.api, request), { status: 409 })
  await assert.rejects(
    savePrivateNote(f.api, { ...payload, path: linkedPath, revision: "9".repeat(40) }),
    { status: 409 },
  )
  assert.deepEqual(f.writes, [])
})
