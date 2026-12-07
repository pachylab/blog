import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import {
  capturePublicArchive,
  savePublicArchive,
  verifyPublicArchive,
  archivedNoteToPrivateDraft,
} from "../tools/web/private-archive.mjs"

const hash = (bytes) => createHash("sha1").update(bytes).digest("hex")
const blobHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
const path = "content/physical-ai/example.md"
const media = "content/physical-ai/media/example/nested/original.bin"
const body = Buffer.from("\ufeff---\r\ntitle: Example\r\n---\r\n\r\nOriginal\r\n")
const asset = Buffer.from([0, 255, 1, 254])

function memoryStore() {
  const entries = new Map()
  const blobs = new Map()
  let head = hash("initial")
  let writes = 0
  let commits = 0
  let wrongBlob = false
  let damagedRead = false

  function put(path, bytes, mode = "100644") {
    const sha = blobHash(bytes)
    blobs.set(sha, Buffer.from(bytes))
    entries.set(path, { path, mode, type: "blob", sha, size: bytes.length })
  }

  const store = {
    async snapshot() {
      const all = new Map(entries)
      const folders = new Set()
      for (const path of entries.keys()) {
        const parts = path.split("/")
        for (let i = 1; i < parts.length; i++) {
          folders.add(parts.slice(0, i).join("/"))
        }
      }
      for (const folder of folders) {
        if (entries.has(folder)) continue
        const children = [...entries.values()]
          .filter((entry) => entry.path.startsWith(folder + "/"))
          .sort((a, b) => a.path.localeCompare(b.path))
        all.set(folder, {
          path: folder,
          mode: "040000",
          type: "tree",
          sha: hash(JSON.stringify(children)),
        })
      }
      return { head, tree: hash(JSON.stringify([...all])), entries: all }
    },
    async readBlobBytes(entry) {
      const bytes = Buffer.from(blobs.get(entry.sha))
      return { bytes: damagedRead ? Buffer.from("damaged") : bytes, revision: entry.sha }
    },
    async createBlob(encoded) {
      writes++
      const bytes = Buffer.from(encoded, "base64")
      const sha = blobHash(bytes)
      blobs.set(sha, bytes)
      return wrongBlob ? hash("wrong") : sha
    },
    async commit(state, files) {
      assert.equal(state.head, head)
      for (const file of files) {
        assert.ok(file.path.startsWith("public-archives/"))
        assert.equal(file.mode, "100644")
        assert.equal(file.type, "blob")
        assert.ok(file.sha)
        assert.ok(!entries.has(file.path))
        put(file.path, blobs.get(file.sha))
      }
      head = hash(head + ++commits)
      return { sha: head }
    },
  }
  return {
    store,
    entries,
    put,
    writes: () => writes,
    commits: () => commits,
    wrongBlob: () => {
      wrongBlob = true
    },
    damagedRead: () => {
      damagedRead = true
    },
  }
}

async function fixture() {
  const source = memoryStore()
  const destination = memoryStore()
  source.put(path, body)
  source.put(media, asset)
  source.put("content/physical-ai/media/other/shared.bin", Buffer.from("shared"))
  destination.put("README.md", Buffer.from("Private fixture"))
  const state = await source.store.snapshot()
  const capture = () => capturePublicArchive(source.store, state, path, blobHash(body))
  return { source, destination, state, capture }
}

test("archive preserves exact Markdown and owned nested media bytes", async () => {
  const f = await fixture()
  const archive = await f.capture()
  assert.deepEqual(
    archive.files.map((file) => file.path),
    [path, media],
  )
  assert.deepEqual(archive.files[0].bytes, body)
  assert.deepEqual(archive.files[1].bytes, asset)
  const receipt = await savePublicArchive(f.destination.store, archive)
  const root = "public-archives/" + receipt.archiveId
  const original = f.destination.entries.get(root + "/original.md")
  const image = f.destination.entries.get(root + "/media/nested/original.bin")
  assert.deepEqual((await f.destination.store.readBlobBytes(original)).bytes, body)
  assert.deepEqual((await f.destination.store.readBlobBytes(image)).bytes, asset)
  const entry = f.destination.entries.get(root + "/manifest.json")
  const manifest = JSON.parse((await f.destination.store.readBlobBytes(entry)).bytes.toString())
  assert.equal(manifest.source.revision, blobHash(body))
  assert.equal(manifest.source.base, f.state.head)
  assert.equal(manifest.files.length, 2)
  assert.ok(manifest.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)))
  assert.equal(f.source.writes(), 0)
  assert.equal(f.source.commits(), 0)
  assert.ok(f.destination.entries.has("README.md"))
  assert.deepEqual(await verifyPublicArchive(f.destination.store, archive, receipt), receipt)
})

test("repeated backup verifies existing bytes without creating new Git objects", async () => {
  const f = await fixture()
  const archive = await f.capture()
  const first = await savePublicArchive(f.destination.store, archive)
  const writes = f.destination.writes()
  const second = await savePublicArchive(f.destination.store, archive)
  assert.deepEqual(second, first)
  assert.equal(f.destination.writes(), writes)
  assert.equal(f.destination.commits(), 1)
})

test("capture rejects changed public revisions and nonregular owned files", async () => {
  const f = await fixture()
  await assert.rejects(capturePublicArchive(f.source.store, f.state, path, "a".repeat(40)), {
    status: 409,
  })
  f.source.put(media, asset, "120000")
  const state = await f.source.store.snapshot()
  await assert.rejects(capturePublicArchive(f.source.store, state, path, blobHash(body)), {
    status: 422,
  })
  assert.equal(f.source.writes(), 0)
})

test("capture refuses corrupt source bytes", async () => {
  const f = await fixture()
  f.source.damagedRead()
  await assert.rejects(f.capture(), { status: 422 })
  assert.equal(f.destination.writes(), 0)
})

test("backup rejects missing original, altered hashes and out-of-scope paths before writing", async () => {
  const f = await fixture()
  const archive = await f.capture()
  const [note, image] = archive.files
  for (const files of [
    [image],
    [note, { ...image, sha256: "0".repeat(64) }],
    [note, { ...image, path: "content/other.bin" }],
    [note, { ...image, path: "content/physical-ai/media/example/../escape.bin" }],
    [note, note],
  ]) {
    await assert.rejects(savePublicArchive(f.destination.store, { ...archive, files }), {
      status: 422,
    })
  }
  assert.equal(f.destination.writes(), 0)
  assert.equal(f.destination.commits(), 0)
})

test("wrong destination blob hash prevents archive commit", async () => {
  const f = await fixture()
  const archive = await f.capture()
  f.destination.wrongBlob()
  await assert.rejects(savePublicArchive(f.destination.store, archive), { status: 422 })
  assert.equal(f.destination.commits(), 0)
})

test("verification refuses missing, changed or extra archive files and stale receipts", async () => {
  const f = await fixture()
  const archive = await f.capture()
  const receipt = await savePublicArchive(f.destination.store, archive)
  const root = "public-archives/" + receipt.archiveId
  await assert.rejects(
    verifyPublicArchive(f.destination.store, archive, {
      ...receipt,
      archiveRevision: "a".repeat(40),
    }),
    { status: 422 },
  )
  const original = root + "/original.md"
  f.destination.entries.delete(original)
  await assert.rejects(verifyPublicArchive(f.destination.store, archive, receipt), { status: 422 })
  f.destination.put(original, Buffer.from("changed"))
  await assert.rejects(savePublicArchive(f.destination.store, archive), { status: 422 })
  f.destination.put(original, body)
  f.destination.put(root + "/extra.bin", asset)
  await assert.rejects(verifyPublicArchive(f.destination.store, archive, receipt), { status: 422 })
  assert.equal(f.destination.commits(), 1)
})

test("read-back verification fails closed even when private commit succeeded", async () => {
  const f = await fixture()
  const archive = await f.capture()
  f.destination.damagedRead()
  await assert.rejects(savePublicArchive(f.destination.store, archive), { status: 422 })
  assert.equal(f.destination.commits(), 1)
  assert.equal(f.source.commits(), 0)
})

const draftId = "12345678-1234-4234-8234-123456789abc"
const gif = Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 44, 0, 0, 0, 0, 1, 0, 1, 0,
  0, 2, 2, 68, 1, 0, 59,
])

test("archived Markdown keeps body bytes and excludes public identifiers and unused media", async () => {
  const f = await fixture()
  const archive = await f.capture()
  const draft = archivedNoteToPrivateDraft(archive, draftId, 123)
  assert.equal(draft.privateId, draftId)
  assert.equal(draft.visibility, "private")
  assert.equal(draft.title, "Example")
  assert.equal(draft.category, "")
  assert.equal(draft.slug, "")
  assert.equal(draft.markdown, "\r\nOriginal\r\n")
  assert.deepEqual(draft.images, [])
  assert.deepEqual(draft.archivedFrom, archive.source)
  assert.equal(draft.archivedAt, 123)
  assert.equal(archive.files.length, 2)
})

test("conversion rewrites relative and reference image destinations without changing code", async () => {
  const f = await fixture()
  const image = "content/physical-ai/media/example/nested/legacy.gif"
  const local = "./media/example/nested/legacy.gif"
  const raw = Buffer.from(
    "---\ntitle: Example\ncontentId: old-id\ncategoryId: physical-ai\n---\n" +
      "![inline](" +
      local +
      ")\n\n![reference][image]\n\n[image]: " +
      local +
      "\n\n~~~md\n![example](" +
      local +
      ")\n~~~\n",
  )
  f.source.put(path, raw)
  f.source.put(image, gif)
  const state = await f.source.store.snapshot()
  const archive = await capturePublicArchive(f.source.store, state, path, blobHash(raw))
  const draft = archivedNoteToPrivateDraft(archive, draftId, 123)
  const name = createHash("sha256").update(gif).digest("hex").slice(0, 32) + ".gif"
  assert.ok(draft.markdown.includes("![inline](./media/" + name + ")"))
  assert.ok(draft.markdown.includes("[image]: ./media/" + name))
  assert.ok(draft.markdown.includes("![example](" + local + ")"))
  assert.deepEqual(draft.images, [gif.toString("base64")])
  assert.deepEqual(draft.metadata, {})
  assert.equal(archive.files.length, 3)
})

test("conversion rejects invalid identity and tampered bytes", async () => {
  const f = await fixture()
  const archive = await f.capture()
  assert.throws(() => archivedNoteToPrivateDraft(archive, "../bad"), { status: 422 })
  archive.files[0].bytes = Buffer.from("tampered")
  assert.throws(() => archivedNoteToPrivateDraft(archive, draftId), { status: 422 })
})

test("conversion refuses referenced unsupported, missing or remote images", async () => {
  const f = await fixture()
  for (const url of [
    "./media/example/nested/original.bin",
    "./media/example/missing.gif",
    "https://example.invalid/image.gif",
  ]) {
    const raw = Buffer.from("---\ntitle: Example\n---\n![image](" + url + ")\n")
    f.source.put(path, raw)
    const state = await f.source.store.snapshot()
    const archive = await capturePublicArchive(f.source.store, state, path, blobHash(raw))
    assert.throws(() => archivedNoteToPrivateDraft(archive, draftId), { status: 422 })
  }
})
