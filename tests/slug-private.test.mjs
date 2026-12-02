import assert from "node:assert/strict"
import test from "node:test"
import { fixtureRegistryBlob } from "./helpers/content-registry.mjs"
import { publish, suggestNoteSlug } from "../tools/web/content.mjs"
import { gitRoot, productionTarget } from "../tools/web/targets.mjs"
import {
  privatePreview,
  privateRecord,
  rebaseAttachments,
} from "../tools/web/admin/private-drafts.js"

const sha = "a".repeat(40)
const tree = "b".repeat(40)
const note = "content/physical-ai/test.md"
const registry = fixtureRegistryBlob()

test("a private publication is refused before making any Git request", async () => {
  await assert.rejects(
    publish(
      () => assert.fail("No Git request expected"),
      { visibility: "private" },
      0,
      productionTarget,
    ),
    { status: 400 },
  )
})

test("a hidden draft reserves its slug and receives a distinct suggestion", async () => {
  const entry = { path: note, type: "blob", mode: "100644", sha, size: 60 }
  const api = async (path, method = "GET") => {
    assert.equal(method, "GET")
    if (path === gitRoot + "/git/ref/heads/v4") return { object: { sha } }
    if (path === gitRoot + "/git/commits/" + sha) return { tree: { sha: tree } }
    if (path.startsWith(gitRoot + "/git/trees/" + tree)) return { tree: [registry.entry, entry] }
    if (path === gitRoot + "/git/blobs/" + registry.entry.sha) return registry.blob
    if (path === gitRoot + "/git/blobs/" + sha) {
      return {
        encoding: "base64",
        content: Buffer.from("---\ntitle: Test\ndraft: true\n---\nExample\n").toString("base64"),
      }
    }
    assert.fail(path)
  }
  const result = await suggestNoteSlug(
    api,
    { category: "physical-ai", slug: "test" },
    productionTarget,
  )
  assert.deepEqual(result, {
    available: false,
    slug: "test-2",
    path: "content/physical-ai/test-2.md",
  })
})

test("changing the new article slug preserves image bytes and rewrites owned references", () => {
  const relative = "./media/test/" + "a".repeat(32) + ".png"
  const source = "첫 줄\r\n![image](" + relative + ")\r\n"
  const result = rebaseAttachments(source, [{ relative, bytes: "fixture" }], "test", "test-2")
  assert.equal(result.markdown, source.replaceAll("./media/test/", "./media/test-2/"))
  assert.equal(result.attachments[0].bytes, "fixture")
  assert.ok(result.attachments[0].relative.startsWith("./media/test-2/"))
})

test("private draft serialization and preview contain no active markup", () => {
  const data = { title: "Private", markdown: "<img src='https://example.com/a'>" }
  const record = privateRecord(data, [{ bytes: "fixture" }], "private-1", 0)
  assert.equal(record.data.visibility, "private")
  assert.equal(record.data.attachments[0].bytes, "fixture")
  assert.equal(record.data.privateId, "private-1")
  assert.ok(!privatePreview(data.markdown).includes("<img"))
  assert.ok(privatePreview(data.markdown).includes("&lt;img"))
})
