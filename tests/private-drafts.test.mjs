import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { test } from "node:test"
import { privateDraftService } from "../tools/web/private-drafts.mjs"
import { CmsError } from "../tools/web/cms-error.mjs"

const hash = (value) => createHash("sha1").update(value).digest("hex")
const blobHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")

// Synthetic image fixture, not user content.
const gif = Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255,
  44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
]).toString("base64")

function fixture() {
  const blobs = new Map()
  const files = new Map()
  let head = hash("initial")
  let commits = 0
  let unavailable = false
  let corruptRead = false
  let rejectWrites = false
  let wrongBlob = false

  function put(path, bytes, mode = "100644") {
    const sha = blobHash(bytes)
    blobs.set(sha, Buffer.from(bytes))
    files.set(path, { path, sha, size: bytes.length, type: "blob", mode })
  }

  put("README.md", Buffer.from("Fixture repository"))
  put("docs/design.md", Buffer.from("Fixture documentation"))

  function treeEntries() {
    const entries = new Map(files)
    const folders = new Set()
    for (const path of files.keys()) {
      const parts = path.split("/")
      for (let i = 1; i < parts.length; i++) {
        folders.add(parts.slice(0, i).join("/"))
      }
    }
    for (const path of folders) {
      const children = [...files.values()]
        .filter((entry) => entry.path.startsWith(path + "/"))
        .sort((a, b) => a.path.localeCompare(b.path))
      entries.set(path, {
        path,
        sha: hash(JSON.stringify(children)),
        mode: "040000",
        type: "tree",
      })
    }
    return entries
  }

  const store = {
    async snapshot() {
      if (unavailable) throw new CmsError(503, "Fixture unavailable")
      return { head, tree: hash(JSON.stringify([...files])), entries: treeEntries() }
    },
    async readBlobBytes(entry) {
      const bytes = Buffer.from(blobs.get(entry.sha))
      return { revision: entry.sha, bytes: corruptRead ? Buffer.from("damaged") : bytes }
    },
    async createBlob(encoded) {
      if (rejectWrites) throw new CmsError(503, "Fixture write unavailable")
      const bytes = Buffer.from(encoded, "base64")
      const sha = blobHash(bytes)
      blobs.set(sha, bytes)
      return wrongBlob ? hash("wrong blob") : sha
    },
    async commit(state, changes) {
      if (state.head !== head) throw new CmsError(409, "Fixture head changed")
      for (const { path, sha, mode } of changes) {
        assert.equal(path.startsWith("private-notes/"), true)
        assert.equal(mode, "100644")
        if (sha === null) {
          files.delete(path)
        } else {
          const bytes = blobs.get(sha)
          files.set(path, { path, sha, mode, type: "blob", size: bytes.length })
        }
      }
      head = hash(head + ++commits)
      return { sha: head }
    },
  }
  return {
    store,
    service: privateDraftService(store),
    files,
    put,
    count: () => commits,
    unavailable: () => {
      unavailable = true
    },
    corruptRead: () => {
      corruptRead = true
    },
    rejectWrites: () => {
      rejectWrites = true
    },
    wrongBlob: () => {
      wrongBlob = true
    },
  }
}

function draft(overrides = {}) {
  return {
    privateId: randomUUID(),
    visibility: "private",
    title: "Fixture draft",
    category: "unregistered-category",
    subcategory: "",
    slug: "same-candidate",
    tags: ["fixture"],
    markdown: "첫 줄\r\n두 번째 줄\n",
    images: [],
    ...overrides,
  }
}

test("independent drafts accept duplicate and empty publication hints", async () => {
  const { service } = fixture()
  const first = draft()
  const second = draft()
  await service.save(first, 1)
  await service.save(second, 2)
  const empty = draft({ slug: "", category: "" })
  await service.save(empty, 3)
  const rows = await service.list()
  assert.deepEqual(
    rows.map((row) => row.id),
    [empty.privateId, second.privateId, first.privateId],
  )
  assert.equal(rows[1].data.slug, rows[2].data.slug)
})

test("body bytes and image paths survive candidate changes", async () => {
  const { service, files } = fixture()
  const input = draft({ markdown: "\uFEFF원문\r\n\n마지막 줄", images: [gif, gif] })
  const saved = await service.save(input, 1)
  const opened = await service.open(input.privateId)
  assert.equal(opened.markdown, input.markdown)
  assert.equal(opened.attachments.length, 1)
  assert.equal(opened.attachments[0].bytes, gif)
  const media = [...files.keys()].filter((path) => path.includes("/media/"))
  const revised = await service.save(
    { ...input, slug: "new-candidate", privateRevision: saved.revision },
    2,
  )
  const updated = await service.open(input.privateId)
  assert.notEqual(revised.revision, saved.revision)
  assert.equal(updated.markdown, input.markdown)
  assert.deepEqual(updated.attachments, opened.attachments)
  assert.deepEqual(
    [...files.keys()].filter((path) => path.includes("/media/")),
    media,
  )
})

test("stale writes and deletes cannot replace a newer revision", async () => {
  const { service, count } = fixture()
  const input = draft()
  const saved = await service.save(input, 1)
  const updated = await service.save(
    { ...input, privateRevision: saved.revision, markdown: "new" },
    2,
  )
  const stale = { ...input, privateRevision: saved.revision }
  await assert.rejects(service.save(stale, 3), { status: 409 })
  await assert.rejects(service.remove(stale), { status: 409 })
  assert.equal(count(), 2)
  const opened = await service.open(input.privateId)
  assert.equal(opened.privateRevision, updated.revision)
  assert.equal(opened.markdown, "new")
})

test("concurrent edits from one base cannot both commit", async () => {
  const { service } = fixture()
  const input = draft()
  const saved = await service.save(input, 1)
  const outcomes = await Promise.allSettled([
    service.save({ ...input, privateRevision: saved.revision, markdown: "first" }, 2),
    service.save({ ...input, privateRevision: saved.revision, markdown: "second" }, 3),
  ])
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1)
  const rejected = outcomes.find((outcome) => outcome.status === "rejected")
  assert.equal(rejected.reason.status, 409)
})

test("deletion preserves unrelated drafts and repository documentation", async () => {
  const { service, files } = fixture()
  const first = draft({ images: [gif] })
  const second = draft({ images: [gif] })
  const saved = await service.save(first, 1)
  await service.save(second, 2)
  await service.remove({ privateId: first.privateId, privateRevision: saved.revision })
  await assert.rejects(service.open(first.privateId), { status: 404 })
  assert.equal((await service.open(second.privateId)).attachments[0].bytes, gif)
  assert.equal(files.has("README.md"), true)
  assert.equal(files.has("docs/design.md"), true)
  assert.equal((await service.list()).length, 1)
})

test("unsafe or invalid inputs cannot create a commit", async () => {
  const { service, count } = fixture()
  for (const overrides of [
    { privateId: "../README.md" },
    { visibility: "public" },
    { path: "content/fixture.md" },
    { revision: hash("public") },
    { images: ["invalid"] },
    { markdown: "x".repeat(250_001) },
    { slug: "control\ncharacter" },
  ]) {
    await assert.rejects(service.save(draft(overrides), 1), { status: 400 })
  }
  assert.equal(count(), 0)
})

test("altered blob bytes and unexpected entries fail closed", async () => {
  const first = fixture()
  const input = draft()
  await first.service.save(input, 1)
  first.corruptRead()
  await assert.rejects(first.service.open(input.privateId), { status: 422 })

  const second = fixture()
  await second.service.save(input, 1)
  const path = "private-notes/" + input.privateId + "/foreign.md"
  second.put(path, Buffer.from("unexpected"), "120000")
  await assert.rejects(second.service.open(input.privateId), { status: 422 })
  const state = await second.store.snapshot()
  const revision = state.entries.get("private-notes/" + input.privateId).sha
  await assert.rejects(
    second.service.remove({ privateId: input.privateId, privateRevision: revision }),
    { status: 422 },
  )
  assert.equal(second.count(), 1)
})

test("provider failure or mismatched destination blob cannot commit", async () => {
  const unavailable = fixture()
  unavailable.unavailable()
  await assert.rejects(unavailable.service.save(draft(), 1), { status: 503 })
  assert.equal(unavailable.count(), 0)

  const rejected = fixture()
  rejected.rejectWrites()
  await assert.rejects(rejected.service.save(draft(), 1), { status: 503 })
  assert.equal(rejected.count(), 0)

  const wrong = fixture()
  wrong.wrongBlob()
  await assert.rejects(wrong.service.save(draft(), 1), { status: 502 })
  assert.equal(wrong.count(), 0)
})
