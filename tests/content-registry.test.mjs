import assert from "node:assert/strict"
import test from "node:test"
import { fixtureRegistry } from "./helpers/content-registry.mjs"
import {
  parseRegistry,
  categoryForFile,
  sourceForFile,
  isCategoryVisible,
  publicationPath,
} from "../tools/content/registry.mjs"
import {
  editableMetadata,
  validateMetadata,
  documentTypes,
  researchTemplates,
  legacyDocumentId,
} from "../tools/content/metadata.mjs"

test("a single approved repository can mount two distinct sources independently of navigation", () => {
  const config = fixtureRegistry()
  config.sources.push({
    ...config.sources[0],
    id: "lab-notes",
    name: "Lab Notes",
    root: "content/lab-notes",
    urlPrefix: "experiments",
  })
  const lab = {
    ...config.categories[0],
    id: "measurements",
    name: "측정",
    sourceId: "lab-notes",
    parentId: "physical-ai",
    path: "content/lab-notes/results",
    urlPath: "methods",
    order: 7,
  }
  config.categories.push(lab)
  const parsed = parseRegistry(JSON.stringify(config))
  const physical = "content/lab-notes/results/motor.md"
  assert.equal(sourceForFile(parsed, physical).id, "lab-notes")
  assert.equal(categoryForFile(parsed, physical).id, "measurements")
  assert.equal(categoryForFile(parsed, physical, "journal").id, "journal")
  assert.equal(publicationPath(parsed, physical, { categoryId: "journal" }), "methods/motor.md")
  assert.equal(
    publicationPath(parsed, physical, { permalink: "archive/motor" }),
    "archive/motor.md",
  )
  assert.equal(
    publicationPath(parsed, "content/lab-notes/ungrouped.md"),
    "experiments/ungrouped.md",
  )
  assert.equal(categoryForFile(parsed, "content/wiki/security/re/index.md").id, "re")
  assert.equal(
    publicationPath(parsed, "content/wiki/security/pwn/index.md"),
    "wiki/security/pwn/index.md",
  )
  parsed.categories.find((c) => c.id === "physical-ai").enabled = false
  assert.equal(isCategoryVisible(parsed, lab), false)
})
test("registry rejects unknown targets, cycles, duplicate routes and disallowed folders", () => {
  const invalid = [
    (r) => (r.sources[0].repository = "example/blog"),
    (r) => r.sources[0].repositoryId++,
    (r) => (r.sources[0].branches.preview = "v4"),
    (r) => (r.sources[0].root = "tools"),
    (r) => (r.categories[0].parentId = r.categories[0].id),
    (r) => (r.categories[0].parentId = "missing"),
    (r) => (r.categories[0].urlPath = "static"),
    (r) => (r.categories[1].urlPath = r.categories[0].urlPath),
    (r) => (r.categories[0].path = "content/private/research"),
    (r) => (r.categories[0].path = "content/a/../b"),
    (r) => (r.categories[0].sourceId = "unregistered"),
    (r) => (r.categories[0].name = r.categories[1].name),
  ]
  for (const mutate of invalid) {
    const copy = fixtureRegistry()
    mutate(copy)
    assert.throws(() => parseRegistry(copy))
  }
  for (const file of [
    "../content/note.md",
    "content/../note.md",
    "content/.private/n.md",
    "content/%2e%2e/x",
    "content/private/n.md",
    "content/samples/n.md",
    "api/admin.js",
  ])
    assert.equal(sourceForFile(fixtureRegistry(), file), null)
})
test("typed writing templates and metadata round-trip unknown fields and permanent identity", () => {
  for (const type of documentTypes) {
    assert.ok(researchTemplates[type].body.includes("## "))
    assert.ok(researchTemplates[type].title)
  }
  const file = "content/wiki/example.md"
  const previous = {
    title: "Original",
    custom: { nested: ["unchanged"] },
    created: "2025-01-02",
    aliases: ["earlier/article"],
    permalink: "fixed/article",
    categoryId: "wiki",
  }
  const input = {
    title: "개정 Title",
    tags: ["공학", "control", "공학"],
    metadata: {
      type: "experiment",
      status: "reviewed",
      series: "Actuators",
      seriesOrder: 1,
      references: ["https://example.org/paper"],
    },
  }
  const data = editableMetadata(previous, input, { date: "2026-01-03", file })
  assert.deepEqual(data.custom, previous.custom)
  assert.deepEqual(data.tags, ["공학", "control"])
  assert.deepEqual(data.aliases, previous.aliases)
  assert.equal(data.permalink, "fixed/article")
  assert.equal(data.contentId, legacyDocumentId(file))
  assert.equal(data.published, undefined)
  const next = editableMetadata(
    data,
    { ...input, metadata: { status: "maintained" } },
    { date: "2026-01-04", file: "content/elsewhere.md" },
  )
  assert.equal(next.contentId, data.contentId)
  assert.equal(next.series, "Actuators")
  assert.throws(() =>
    editableMetadata(
      previous,
      { ...input, metadata: { permalink: "new" } },
      { date: "2026-01-04" },
    ),
  )
  assert.throws(() => validateMetadata({ ...data, created: "2026-02-30" }))
  assert.throws(() => validateMetadata({ ...data, aliases: ["../secret"] }))
  assert.throws(() => validateMetadata({ ...data, type: "unknown" }))
  const created = editableMetadata(
    {},
    { title: "새 글", tags: [] },
    { isNew: true, date: "2026-01-01" },
  )
  assert.equal(created.type, "technical-note")
  assert.ok(created.contentId)
  assert.doesNotThrow(() => validateMetadata({ title: "기존 문서" }))
})

test("frontmatter uses the configured data parser and preserves Markdown body bytes", async () => {
  const { readContentMarkdown } = await import("../tools/content/frontmatter.mjs")
  const body = "\r\n---\r\n\r\n한 줄  \r\nnext\r\n"
  const { content, data } = readContentMarkdown(
    Buffer.from("---\r\ntitle: 기록\r\ndate: 2026-01-01\r\nextensions: [a, b]\r\n---\r\n" + body),
  )
  assert.deepEqual(data, { title: "기록", date: "2026-01-01", extensions: ["a", "b"] })
  assert.equal(content, body)
  assert.deepEqual(readContentMarkdown("# Markdown"), { data: {}, content: "# Markdown" })
  assert.throws(() => readContentMarkdown("---other\nfield: value\n---\n"))
  assert.throws(() => readContentMarkdown("---\ndraft: true\n"))
  assert.throws(() => readContentMarkdown("---\n- list\n---\n"))
})
