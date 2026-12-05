import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { test } from "node:test"
import { privatePublication, publicDraftInput } from "../tools/web/private-publication.mjs"
import { CmsError } from "../tools/web/cms-error.mjs"
import { gitRoot, repository, repositoryId } from "../tools/web/targets.mjs"
import { fixtureRegistryBlob } from "./helpers/content-registry.mjs"

const hash = (data) => createHash("sha256").update(data).digest("hex")
const blobHash = (bytes) =>
  createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
const gif = Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 44, 0, 0, 0, 0, 1, 0, 1, 0,
  0, 2, 2, 68, 1, 0, 59,
])
const name = hash(gif).slice(0, 32) + ".gif"
const relative = "./media/" + name
const path = "content/physical-ai/candidate.md"
const key = Buffer.alloc(32, 8)
const binding = hash("fixture session")
const issued = Date.UTC(2026, 0, 1)
const revision = "a".repeat(40)
const initialHead = "b".repeat(40)
const initialTree = "c".repeat(40)

function fixture() {
  const registry = fixtureRegistryBlob()
  const draft = {
    privateId: randomUUID(),
    privateRevision: revision,
    visibility: "private",
    category: "physical-ai",
    subcategory: "",
    slug: "candidate",
    title: "Fixture publication",
    tags: ["fixture"],
    metadata: { description: "Synthetic content" },
    markdown: "Original\n\n![image](" + relative + ")\n",
    attachments: [{ relative, bytes: gif.toString("base64"), size: gif.length }],
  }
  let time = issued
  let head = initialHead
  let occupied = false
  let review
  let change
  const calls = []
  const blobs = new Map()
  const published = new Map()

  async function api(route, method = "GET", data) {
    calls.push({ route, method, data })
    if (route === gitRoot + "/branches/v4") return { protected: true }
    if (route === gitRoot + "/git/ref/heads/v4") return { object: { sha: head } }
    if (route === gitRoot + "/git/commits/" + head) return { tree: { sha: initialTree } }
    if (route === gitRoot + "/git/trees/" + initialTree + "?recursive=1") {
      const entries = [registry.entry]
      if (occupied) entries.push({ path, type: "blob", mode: "100644", sha: revision, size: 12 })
      return { tree: entries, truncated: false }
    }
    if (route === gitRoot + "/git/blobs/" + registry.entry.sha) return registry.blob
    if (route === gitRoot + "/git/blobs" && method === "POST") {
      const bytes = Buffer.from(data.content, "base64")
      const sha = blobHash(bytes)
      blobs.set(sha, bytes)
      return { sha }
    }
    if (route === gitRoot + "/git/trees" && method === "POST") {
      assert.equal(data.base_tree, initialTree)
      for (const file of data.tree) published.set(file.path, blobs.get(file.sha))
      return { sha: "d".repeat(40) }
    }
    if (route.startsWith(gitRoot + "/pulls?")) return review ? [review] : []
    if (route.startsWith(gitRoot + "/git/ref/heads/codex/publish/")) {
      throw new CmsError(404, "No fixture review")
    }
    if (route === gitRoot + "/git/commits" && method === "POST") {
      change = data
      return { sha: "e".repeat(40) }
    }
    if (route === gitRoot + "/git/refs" && method === "POST") return {}
    if (route === gitRoot + "/git/commits/" + "e".repeat(40)) {
      return { tree: { sha: change.tree }, parents: change.parents.map((sha) => ({ sha })) }
    }
    if (route === gitRoot + "/pulls" && method === "POST") {
      review = {
        number: 7,
        state: "open",
        head: { ref: data.head, sha: "e".repeat(40), repo: { id: repositoryId } },
        base: { ref: "v4", repo: { id: repositoryId } },
      }
      return review
    }
    if (route === gitRoot) {
      return { id: repositoryId, full_name: repository, allow_auto_merge: false }
    }
    assert.fail("Unexpected fixture request: " + method + " " + route)
  }

  const options = {
    drafts: {
      async open(id) {
        assert.equal(id, draft.privateId)
        return structuredClone(draft)
      },
    },
    publicApi: api,
    key,
    actor: 123,
    binding,
    now: () => time,
  }
  const service = privatePublication(options)
  const input = { privateId: draft.privateId, privateRevision: revision }
  const approve = (preview) => ({ ...input, approval: preview.approval, confirmPublic: true })
  return {
    draft,
    service,
    options,
    input,
    approve,
    published,
    writes: () => calls.filter((call) => call.method !== "GET"),
    advance: (ms) => {
      time += ms
    },
    changeHead: () => {
      head = "f".repeat(40)
    },
    occupy: () => {
      occupied = true
    },
  }
}

test("private image conversion preserves code samples and reference syntax", () => {
  const { draft } = fixture()
  draft.markdown = [
    "![inline](" + relative + ")",
    "",
    "![reference][image]",
    "",
    "[image]: " + relative,
    "",
    "```md",
    "![example](" + relative + ")",
    "```",
  ].join("\r\n")
  const result = publicDraftInput(draft)
  const publicRelative = "./media/candidate/" + name
  assert.ok(result.markdown.includes("![inline](" + publicRelative + ")"))
  assert.ok(result.markdown.includes("[image]: " + publicRelative))
  assert.ok(result.markdown.includes("![example](" + relative + ")"))
  assert.deepEqual(result.images, [gif.toString("base64")])
  assert.ok(result.markdown.includes("\r\n"))
})

test("unused or mismatched private attachment references are rejected", () => {
  const { draft } = fixture()
  assert.throws(() => publicDraftInput({ ...draft, markdown: "No image" }), { status: 400 })
  assert.throws(() => publicDraftInput({ ...draft, markdown: "[download](" + relative + ")" }), {
    status: 400,
  })
  assert.throws(
    () =>
      publicDraftInput({
        ...draft,
        attachments: [{ ...draft.attachments[0], relative: "./media/invalid.gif" }],
      }),
    { status: 400 },
  )
})

test("preparation exposes the exact public candidate without any Git writes", async () => {
  const f = fixture()
  const before = structuredClone(f.draft)
  const preview = await f.service.prepare(f.input)
  assert.equal(preview.path, path)
  assert.equal(preview.base, initialHead)
  assert.equal(preview.privateRevision, revision)
  assert.equal(preview.expiresAt, issued + 300_000)
  assert.equal(preview.assets[0].sha256, hash(gif))
  assert.ok(preview.markdown.includes("./media/candidate/" + name))
  assert.deepEqual(f.draft, before)
  assert.deepEqual(f.writes(), [])
})

test("missing consent, invalid signature and changed session cannot write public objects", async () => {
  const f = fixture()
  const preview = await f.service.prepare(f.input)
  const approved = f.approve(preview)
  await assert.rejects(f.service.publish({ ...approved, confirmPublic: false }), { status: 400 })
  const tail = approved.approval.endsWith("0") ? "1" : "0"
  const modified = approved.approval.slice(0, -1) + tail
  await assert.rejects(f.service.publish({ ...approved, approval: modified }), { status: 409 })
  const other = privatePublication({ ...f.options, binding: hash("other session") })
  await assert.rejects(other.publish(approved), { status: 409 })
  assert.deepEqual(f.writes(), [])
})

test("expired approval and changed private content or revision require new review", async () => {
  const f = fixture()
  const approved = f.approve(await f.service.prepare(f.input))
  f.draft.markdown += "\nUnreviewed change"
  await assert.rejects(f.service.publish(approved), { status: 409 })
  f.draft.privateRevision = "9".repeat(40)
  await assert.rejects(f.service.publish(approved), { status: 409 })
  f.advance(300_000)
  await assert.rejects(f.service.publish(approved), { status: 409 })
  assert.deepEqual(f.writes(), [])
})

test("changed public base and occupied candidate paths block approval before Git writes", async () => {
  const f = fixture()
  const approved = f.approve(await f.service.prepare(f.input))
  f.changeHead()
  await assert.rejects(f.service.publish(approved), { status: 409 })
  f.occupy()
  await assert.rejects(f.service.prepare(f.input), { status: 409 })
  assert.deepEqual(f.writes(), [])
})

test("approved exact bytes are published and the private original remains unchanged", async () => {
  const f = fixture()
  const before = structuredClone(f.draft)
  const preview = await f.service.prepare(f.input)
  const result = await f.service.publish(f.approve(preview))
  assert.equal(result.path, path)
  assert.equal(result.review, 7)
  assert.equal(result.autoMerge, "disabled")
  assert.equal(f.published.get(path).toString("utf8"), preview.markdown)
  assert.deepEqual(f.published.get("content/physical-ai/media/candidate/" + name), gif)
  assert.deepEqual(f.draft, before)
  const writes = JSON.stringify(f.writes())
  assert.ok(!writes.includes(f.draft.privateId))
  assert.ok(!writes.includes(preview.approval))
  assert.ok(!f.writes().some((call) => call.method === "PATCH"))
})
