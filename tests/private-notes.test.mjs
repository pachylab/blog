import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { CmsError } from "../tools/web/cms-error.mjs"
import {
  deletePrivateNote,
  draftBranch,
  listPrivateNotes,
  openPrivateNote,
  savePrivateNote,
} from "../tools/web/private-notes.mjs"
import { gitRoot } from "../tools/web/targets.mjs"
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

function fixture() {
  const blobs = new Map([[registry.entry.sha, registry.blob.content]])
  const trees = new Map()
  const commits = new Map()
  const writes = []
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
    if (path === gitRoot + "/git/ref/heads/v4") return { object: { sha: publicHead } }
    if (path === gitRoot + "/git/commits/" + publicHead) return { tree: { sha: publicTree } }
    if (path === gitRoot + "/git/trees/" + publicTree + "?recursive=1") {
      return { tree: [registry.entry], truncated: false }
    }
    if (path.startsWith(gitRoot + "/git/commits/")) {
      return { tree: { sha: commits.get(path.split("/").at(-1)) } }
    }
    if (path.startsWith(gitRoot + "/git/trees/")) {
      return { tree: trees.get(path.split("/").at(-1).split("?")[0]), truncated: false }
    }
    if (path.startsWith(gitRoot + "/git/blobs/")) {
      return { encoding: "base64", content: blobs.get(path.split("/").at(-1)) }
    }
    if (path === gitRoot + "/git/blobs") {
      const sha = hash(data.content)
      blobs.set(sha, data.content)
      return { sha }
    }
    if (path === gitRoot + "/git/trees") {
      const entries = new Map(
        trees
          .get(data.base_tree)
          .filter((entry) => entry.type === "blob")
          .map((entry) => [entry.path, entry]),
      )
      for (const file of data.tree) {
        assert.ok(file.path.startsWith(root + "/"))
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
      assert.deepEqual(data.parents, [current])
      const sha = hash(data)
      commits.set(sha, data.tree)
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
