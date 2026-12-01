import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import matter from "gray-matter"
import { collectContent } from "../tools/content/collect.mjs"
import { registry, sourceForFile } from "../tools/content/registry.mjs"

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pachylab-collect-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = async (file, data) => {
    const path = join(root, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
  const output = join(root, "stage")
  const config = structuredClone(registry)
  return { root, output, config, put }
}

test("collect registered content and attachments without staging draft media or disabled source files", async (t) => {
  const { root, output, config, put } = await fixture(t)
  config.sources.push({
    ...config.sources[0],
    id: "private-section",
    name: "Private Section",
    root: "content/internal",
    urlPrefix: "internal",
    publish: false,
  })
  config.categories.push({
    ...config.categories[0],
    id: "internal",
    name: "Internal",
    sourceId: "private-section",
    path: "content/internal",
    urlPath: "internal",
  })
  const description = "Lab <strong>notes</strong> [link](https://example.test)"
  const projects = config.categories.find(({ id }) => id === "projects")
  Object.assign(projects, { description, enabled: false, nav: false })
  config.categories.find(({ id }) => id === "physical-ai").nav = false
  await put("content/index.md", "# Home\n")
  const doc =
    "---\ntitle: Lab\n---\n\n![scope](./media/lab/scope.png)\n\n[Open image](media/lab/scope.png)\n"
  await put("content/physical-ai/lab.md", doc)
  const media = Buffer.from("image sentinel")
  await put("content/physical-ai/media/lab/scope.png", media)
  await put("content/physical-ai/future.md", "---\ndraft: true\n---\nDraft")
  await put("content/physical-ai/media/future/secret.png", "draft media")
  await put("content/physical-ai/media/missing/secret.png", "missing owner")
  await put("content/physical-ai/withheld/index.md", '---\ndraft: "true"\n---\nDraft')
  await put("content/physical-ai/withheld/child.md", "# Child")
  await put("content/physical-ai/withheld/secret.png", "draft folder image")
  await put("content/internal/private-note.md", "# Disabled")
  await put("content/.obsidian/private-note.md", "# Hidden")
  for (const path of [
    "content/_drafts/unlisted.md",
    "content/physical-ai/_drafts/unlisted.png",
    "content/wiki/Private/unlisted.md",
  ]) {
    await put(path, "excluded")
    assert.equal(sourceForFile(config, path), null)
  }

  const revision = "a".repeat(40)
  const result = await collectContent({ root, output, registry: config, revision })
  assert.equal(result.revision, revision)
  assert.deepEqual(
    result.files
      .filter(({ kind }) => kind !== "category")
      .map(({ publishedPath }) => publishedPath),
    ["index.md", "physical-ai/lab.md", "physical-ai/media/lab/scope.png"],
  )
  const note = result.files.find(({ publishedPath }) => publishedPath === "physical-ai/lab.md")
  assert.equal(note.sourceId, "blog")
  assert.equal(note.categoryId, "physical-ai")
  assert.equal(note.physicalPath, "content/physical-ai/lab.md")
  assert.equal(note.sha256, createHash("sha256").update(doc).digest("hex"))
  assert.equal(
    await readFile(join(output, note.publishedPath), "utf8"),
    doc.replace("](media/lab/scope.png)", "](/physical-ai/media/lab/scope.png)"),
  )
  assert.deepEqual(await readFile(join(output, "physical-ai/media/lab/scope.png")), media)
  const generated = matter(await readFile(join(output, "projects/index.md"), "utf8"))
  assert.equal(generated.data.listing, true)
  assert.equal(generated.data.description, description)
  assert.equal(generated.content.trim(), "")
  await assert.rejects(access(join(output, "internal")))
  await assert.rejects(access(join(output, "physical-ai/media/future")))
  await assert.rejects(access(join(output, "_drafts")))
  await assert.rejects(access(join(output, "physical-ai/_drafts")))
})

test("use a logical mount and fixed permalink with legacy aliases and relative links", async (t) => {
  const { root, output, config, put } = await fixture(t)
  config.sources.push({
    ...config.sources[0],
    id: "lab",
    name: "Lab",
    root: "content/lab",
    urlPrefix: "research",
  })
  await put(
    "content/lab/entries/note.md",
    "---\ntitle: Note\npermalink: stability/solution\n---\n---\n\n" +
      "Body above a second thematic break\n\n---\n\n" +
      "[Neighbor](./reference.md#heading)\n\n" +
      "[Nested](sub/reference.md?mode=quick#heading)\n\n" +
      "[Legacy root](sub/same.md#same) and [Explicit neighbor](./sub/same.md#same)\n\n" +
      "![Scope][scope]\n\n[scope]: images/a.png?size=small#crop\n",
  )
  await put("content/lab/entries/reference.md", "# Heading\n")
  await put("content/lab/entries/sub/reference.md", "# Heading\n")
  await put("content/lab/entries/sub/same.md", "# Nested\n")
  await put("content/sub/same.md", "# Root legacy\n")
  await put("content/lab/entries/images/a.png", "image sentinel")
  const { files } = await collectContent({
    root,
    output,
    registry: config,
    revision: "b".repeat(40),
  })
  const note = files.find(({ publishedPath }) => publishedPath === "stability/solution.md")
  assert.equal(note.sourceId, "lab")
  assert.equal(note.physicalPath, "content/lab/entries/note.md")
  const parsed = matter(await readFile(join(output, note.publishedPath), "utf8"))
  assert.deepEqual(parsed.data.aliases, ["research/entries/note"])
  assert.equal(parsed.data.permalink, undefined)
  assert.match(parsed.content, /^---\n\nBody above a second thematic break\n\n---\n/)
  assert.match(parsed.content, /\/research\/entries\/reference\.md#heading/)
  assert.ok(parsed.content.includes("(/research/entries/sub/reference.md?mode=quick#heading)"))
  assert.ok(parsed.content.includes("[Legacy root](sub/same.md#same)"))
  assert.ok(parsed.content.includes("[Explicit neighbor](/research/entries/sub/same.md#same)"))
  assert.ok(parsed.content.includes("[scope]: /research/entries/images/a.png?size=small#crop"))
  assert.match(await readFile(join(root, note.physicalPath), "utf8"), /\.\/reference\.md#heading/)
})

test("reject one persistent content ID shared between a published note and a draft", async (t) => {
  const { root, output, config, put } = await fixture(t)
  config.sources.push({
    ...config.sources[0],
    id: "lab",
    name: "Lab",
    root: "content/lab",
    urlPrefix: "research",
  })
  await put("content/physical-ai/a.md", "---\ncontentId: stable-id\n---\nPublished note")
  await put("content/lab/b.md", "---\ncontentId: stable-id\ndraft: true\n---\nDraft note")
  await assert.rejects(collectContent({ root, output, registry: config }), /Duplicate contentId/)
  await assert.rejects(access(output))
})

test("reject a Quartz slug collision before writing staging files", async (t) => {
  const { root, output, config, put } = await fixture(t)
  await put("content/physical-ai/Same note.md", "# One")
  await put("content/physical-ai/same-note.md", "# Two")
  await assert.rejects(collectContent({ root, output, registry: config }), /Publication collision/)
  await assert.rejects(access(output))
})

test("reject a legacy alias that would shadow another public page", async (t) => {
  const { root, output, config, put } = await fixture(t)
  await put("content/physical-ai/existing.md", "# Existing")
  await put(
    "content/physical-ai/next.md",
    "---\naliases:\n  - physical-ai/existing\n---\n\n# Next\n",
  )
  await assert.rejects(collectContent({ root, output, registry: config }), /Publication collision/)
  await assert.rejects(access(output))
})

test("reject explicit metadata referencing an unregistered category", async (t) => {
  const { root, output, config, put } = await fixture(t)
  await put("content/physical-ai/lab.md", "---\ncategoryId: unregistered\n---\n\n# Lab\n")
  await assert.rejects(
    collectContent({ root, output, registry: config }),
    /Unknown document category/,
  )
  await assert.rejects(access(output))
})

test("reject a symlink in a publishable source", async (t) => {
  const { root, output, config, put } = await fixture(t)
  await put("content/physical-ai/index.md", "# Physical AI")
  await put("nonpublic.md", "Only for this fixture")
  await symlink(join(root, "nonpublic.md"), join(root, "content/physical-ai/external.md"))
  await assert.rejects(
    collectContent({ root, output, registry: config }),
    /Symlinks cannot be published/,
  )
  await assert.rejects(access(output))
})
