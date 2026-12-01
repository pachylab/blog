import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { fixtureRegistry } from "./helpers/content-registry.mjs"
import { readContentMarkdown } from "../tools/content/frontmatter.mjs"
import { maxTemplateFileBytes, templatePath } from "../tools/content/templates.mjs"
import { registryPath } from "../tools/content/registry.mjs"
import { attachment, listNotes, openNote, publish } from "../tools/web/content.mjs"
import { changeDocument, changeStructure, getStructure } from "../tools/web/online-structure.mjs"
import { changeTemplate } from "../tools/web/online-templates.mjs"
import { gitRoot, previewTarget, productionTarget, repositoryId } from "../tools/web/targets.mjs"

const defaults = fixtureRegistry()

function fakeGit(config = defaults, documents = {}) {
  const hash = (text) => createHash("sha1").update(text).digest("hex")
  const blobs = new Map()
  const writes = []
  const entries = new Map()
  let head = "a".repeat(40)
  let tree = "b".repeat(40)
  let staged
  function put(path, text) {
    const sha = hash(text)
    blobs.set(sha, text)
    entries.set(path, { path, sha, mode: "100644", type: "blob", size: Buffer.byteLength(text) })
  }
  put(registryPath, JSON.stringify(config))
  for (const [path, text] of Object.entries(documents)) put(path, text)
  async function api(path, method = "GET", data) {
    assert.ok(path.startsWith(gitRoot + "/git/"))
    const route = path.slice(gitRoot.length)
    if (method === "GET") {
      if (route === "/git/ref/heads/codex/mvp") return { object: { sha: head } }
      if (route === "/git/commits/" + head) return { tree: { sha: tree } }
      if (route === "/git/trees/" + tree + "?recursive=1") return { tree: [...entries.values()] }
      if (route.startsWith("/git/blobs/")) {
        const text = blobs.get(route.split("/").at(-1))
        assert.notEqual(text, undefined)
        return { encoding: "base64", content: Buffer.from(text).toString("base64") }
      }
    }
    writes.push({ route, method, data })
    if (route === "/git/blobs" && method === "POST") {
      const text = Buffer.from(data.content, data.encoding).toString("utf-8")
      const sha = hash(text)
      blobs.set(sha, text)
      return { sha }
    }
    if (route === "/git/trees" && method === "POST") {
      assert.equal(data.base_tree, tree)
      staged = data.tree
      return { sha: hash(JSON.stringify(staged)) }
    }
    if (route === "/git/commits" && method === "POST") {
      assert.deepEqual(data.parents, [head])
      return { sha: hash(JSON.stringify(data)) }
    }
    if (route === "/git/refs/heads/codex/mvp" && method === "PATCH") {
      assert.equal(data.force, false)
      for (const file of staged) {
        if (file.sha)
          entries.set(file.path, { ...file, size: Buffer.byteLength(blobs.get(file.sha)) })
        else entries.delete(file.path)
      }
      tree = hash(JSON.stringify(staged))
      head = data.sha
      return { object: { sha: head } }
    }
    assert.fail(method + " " + route)
  }
  return { api, entries, blobs, writes }
}

async function expected(git) {
  const { revision, head } = await getStructure(git.api, previewTarget)
  return { expectedRevision: revision, expectedHead: head }
}

async function apply(git, action, params, ...additional) {
  const input = { ...(await expected(git)), ...params }
  const before = git.writes.length
  const { confirmation, plan } = await action(
    git.api,
    { ...input, dryRun: true },
    previewTarget,
    ...additional,
  )
  assert.ok(plan && confirmation)
  assert.equal(git.writes.length, before)
  return action(git.api, { ...input, confirmation }, previewTarget, ...additional)
}

test("template edits persist to the fixed template file and leave existing articles and other templates intact", async () => {
  const path = "content/physical-ai/existing.md"
  const git = fakeGit(defaults, { [path]: "---\ntitle: 기존 문서\n---\n이전에 삽입한 텍스트\n" })
  const existing = git.entries.get(path).sha
  const basis = await getStructure(git.api, previewTarget)
  assert.equal(basis.templateRevision, null)
  const body = "## 가설\n\n\n전제 조건  \n다음 줄\n"
  const input = { type: "experiment", title: "변경된 실험 양식", body, expectedRevision: null }
  const updated = await changeTemplate(
    git.api,
    {
      ...input,
      path: "content/physical-ai/existing.md",
      branch: "v4",
      repository: "other/repo",
    },
    previewTarget,
  )
  assert.deepEqual(git.writes.find((call) => call.route === "/git/trees").data.tree, [
    { path: templatePath, mode: "100644", type: "blob", sha: updated.templateRevision },
  ])
  assert.equal(git.entries.get(path).sha, existing)
  const reopened = await getStructure(git.api, previewTarget)
  assert.deepEqual(reopened.researchTemplates, {
    ...basis.researchTemplates,
    experiment: { title: input.title, body },
  })
  assert.equal(reopened.templateRevision, updated.templateRevision)
  assert.equal(reopened.head, updated.sha)
  const changedStructure = await apply(git, changeStructure, {
    kind: "category",
    id: "projects",
    operation: "remove",
  })
  assert.deepEqual(changedStructure.researchTemplates, reopened.researchTemplates)
  assert.equal(changedStructure.templateRevision, reopened.templateRevision)
  const writes = git.writes.length
  await assert.rejects(changeTemplate(git.api, input, previewTarget), { status: 409 })
  await assert.rejects(
    changeTemplate(git.api, { ...input, expectedRevision: undefined }, previewTarget),
    { status: 400 },
  )
  await assert.rejects(
    changeTemplate(
      git.api,
      {
        ...input,
        type: "other-type",
        expectedRevision: reopened.templateRevision,
      },
      previewTarget,
    ),
  )
  assert.equal(git.writes.length, writes)
  const next = await changeTemplate(
    git.api,
    {
      type: "concept",
      title: "개념 카드",
      body: "## 원리\n",
      expectedRevision: reopened.templateRevision,
    },
    previewTarget,
  )
  assert.equal(next.researchTemplates.experiment.body, body)
  assert.equal(next.researchTemplates.concept.title, "개념 카드")
})

test("a template write refuses malformed repository configuration and non-regular paths", async () => {
  const git = fakeGit(defaults, { [templatePath]: "invalid json" })
  const entry = git.entries.get(templatePath)
  const input = { type: "concept", title: "개념", body: "## 개념", expectedRevision: entry.sha }
  await assert.rejects(changeTemplate(git.api, input, previewTarget), { status: 422 })
  entry.mode = "120000"
  await assert.rejects(changeTemplate(git.api, input, previewTarget), { status: 422 })
  entry.mode = "100644"
  entry.size = maxTemplateFileBytes + 1
  await assert.rejects(changeTemplate(git.api, input, previewTarget), { status: 413 })
  assert.deepEqual(git.writes, [])
})

test("a concurrent branch update leaves the template unchanged and allows a retry", async () => {
  const git = fakeGit()
  const input = {
    type: "journal",
    title: "오늘의 실험",
    body: "## 실험 결과\n",
    expectedRevision: null,
  }
  const racingApi = (path, method, data) => {
    if (method === "PATCH") {
      assert.equal(data.force, false)
      throw Object.assign(new Error("Reference head changed"), { status: 422 })
    }
    return git.api(path, method, data)
  }
  await assert.rejects(changeTemplate(racingApi, input, previewTarget), { status: 409 })
  assert.equal(git.entries.has(templatePath), false)
  const retry = await changeTemplate(git.api, input, previewTarget)
  assert.equal(retry.templateRevision, git.entries.get(templatePath).sha)
})

test("a production template edit uses a protected base and leaves the active template in place until review", async () => {
  const git = fakeGit()
  const input = { type: "concept", title: "검토 제안", body: "## 개념\n", expectedRevision: null }
  let protectedBranch = false
  let proposed
  let reviewRef
  let pull
  async function api(path, method = "GET", data) {
    const route = path.slice(gitRoot.length)
    assert.notEqual(method, "PATCH")
    if (route === "/branches/v4") return { protected: protectedBranch }
    if (route === "/git/ref/heads/v4") return git.api(gitRoot + "/git/ref/heads/codex/mvp")
    if (route.startsWith("/pulls?")) return pull ? [pull] : []
    if (route.startsWith("/git/ref/heads/codex/publish/"))
      throw Object.assign(new Error("Missing review branch"), { status: 404 })
    if (route === "/git/commits" && method === "POST") {
      const commit = await git.api(path, method, data)
      proposed = {
        sha: commit.sha,
        tree: { sha: data.tree },
        parents: data.parents.map((sha) => ({ sha })),
      }
      return commit
    }
    if (proposed && route === "/git/commits/" + proposed.sha) return proposed
    if (route === "/git/refs") {
      assert.match(data.ref, /^refs\/heads\/codex\/publish\/[a-f0-9]{64}$/)
      reviewRef = data.ref.slice("refs/heads/".length)
      return {}
    }
    if (route === "/pulls" && method === "POST") {
      assert.equal(data.base, "v4")
      assert.equal(data.head, reviewRef)
      pull = {
        number: 7,
        state: "open",
        base: { ref: "v4", repo: { id: repositoryId } },
        head: { ref: reviewRef, sha: proposed.sha, repo: { id: repositoryId } },
      }
      return pull
    }
    return git.api(path, method, data)
  }
  await assert.rejects(changeTemplate(api, input, productionTarget), { status: 403 })
  assert.deepEqual(git.writes, [])
  protectedBranch = true
  const result = await changeTemplate(api, input, productionTarget)
  assert.deepEqual(result, { sha: proposed.sha, review: 7, reviewRef })
  assert.deepEqual(await changeTemplate(api, input, productionTarget), result)
  pull.state = "closed"
  pull.merged_at = null
  await assert.rejects(changeTemplate(api, input, productionTarget), {
    status: 422,
    message: /#7.*다시 열거나/,
  })
  assert.equal((await getStructure(api, productionTarget)).templateRevision, null)
})

test("an administrator can retire an empty category without changing other Git snapshots", async () => {
  const git = fakeGit()
  const other = fakeGit()
  const article = {
    category: "projects",
    title: "Fixture project",
    slug: "fixture-project",
    tags: [],
    markdown: "Isolated fixture article.",
  }
  await apply(git, changeStructure, { kind: "category", operation: "remove", id: "projects" })
  const writes = git.writes.length
  await assert.rejects(publish(git.api, article), { status: 400 })
  assert.equal(git.writes.length, writes)
  assert.equal((await publish(other.api, article)).route, "/blog/projects/fixture-project")
})

test("a missing registry stops publication before any Git write", async () => {
  const git = fakeGit()
  git.entries.delete(registryPath)
  await assert.rejects(
    publish(git.api, {
      category: "physical-ai",
      slug: "cannot-save",
      title: "Fixture",
      tags: [],
      markdown: "Must stay local.",
    }),
    { status: 503 },
  )
  assert.equal(git.writes.length, 0)
})

test("an approved source and category control new CMS write and public paths", async () => {
  const git = fakeGit()
  await apply(git, changeStructure, {
    kind: "source",
    operation: "save",
    id: "lab",
    value: {
      name: "Lab",
      description: "",
      order: 20,
      enabled: true,
      publish: true,
      root: "content/lab-data",
      urlPrefix: "labs",
      access: "edit",
      repository: "someone/forged",
      repositoryId: 1,
      branches: { preview: "test", production: "main" },
    },
  })
  const state = await getStructure(git.api, previewTarget)
  const source = state.registry.sources.find((value) => value.id === "lab")
  assert.equal(source.repository, "pachylab/blog")
  assert.deepEqual(source.branches, { preview: "codex/mvp", production: "v4" })
  await apply(git, changeStructure, {
    kind: "category",
    operation: "save",
    id: "measurements",
    value: {
      name: "Measurements",
      description: "",
      order: 5,
      enabled: true,
      nav: true,
      path: "content/lab-data/measure",
      urlPath: "labs/measurements",
      sourceId: "lab",
      parentId: null,
    },
  })
  const result = await publish(
    git.api,
    {
      category: "measurements",
      slug: "measurement-a",
      title: "Measurement A",
      tags: [],
      markdown: "Sample only",
      metadata: {
        series: "Bench notes",
        seriesOrder: 2,
        references: ["https://example.com/notes"],
      },
    },
    Date.UTC(2026, 10, 30),
    previewTarget,
  )
  assert.equal(result.path, "content/lab-data/measure/measurement-a.md")
  assert.equal(result.route, "/blog/labs/measurements/measurement-a")
  const notes = await listNotes(git.api)
  assert.equal(notes[0].sourceId, "lab")
  assert.equal(notes[0].categoryId, "measurements")
  const note = await openNote(git.api, result.path)
  assert.equal(note.metadata.series, "Bench notes")
  assert.equal(note.metadata.seriesOrder, 2)
  assert.deepEqual(note.metadata.references, ["https://example.com/notes"])
})

test("logical bulk moves use one commit and preserve URLs, bodies, and identity", async () => {
  const first = "content/physical-ai/first.md"
  const second = "content/wiki/second.md"
  const body =
    "\r\n\r\n## Keep this heading\r\n\r\n![Diagram](./diagram.svg)  \nKeep this final line"
  const git = fakeGit(defaults, {
    [first]: "---\ntitle: First\ncontentId: stable-first\nlegacyRating: 5\n---\n" + body,
    [second]: "---\ntitle: Second\n---\n" + body,
  })
  const documents = [first, second].map((path) => ({ path, revision: git.entries.get(path).sha }))
  const moved = await apply(git, changeDocument, { documents, categoryId: "journal" }, "move")
  assert.equal(git.writes.filter((write) => write.route === "/git/commits").length, 1)
  assert.deepEqual(
    moved.plan.documents.map((item) => item.route),
    ["/blog/physical-ai/first", "/blog/wiki/second"],
  )
  const text = git.blobs.get(git.entries.get(first).sha)
  assert.equal(readContentMarkdown(text).content, body)
  assert.match(text, /contentId: stable-first/)
  assert.match(text, /legacyRating: 5/)
  assert.match(text, /categoryId: journal/)
  await assert.rejects(
    changeDocument(
      git.api,
      { ...(await expected(git)), documents, categoryId: "journal", dryRun: true },
      previewTarget,
      "move",
    ),
    { status: 409 },
  )
})

test("online editing an existing note preserves its exact byte body and unknown metadata", async () => {
  const path = "content/physical-ai/existing.md"
  const body = "\r\n\r\n# 한글 제목\r\n\r\nHard break  \nnext line\r\n\r\nTrailing line"
  const git = fakeGit(defaults, {
    [path]: "---\ntitle: Existing\ncustom:\n  trial: '004'\n---\n" + body,
  })
  const original = await openNote(git.api, path)
  assert.equal(original.markdown, body)
  await publish(git.api, { ...original, title: "Changed title" }, 0, previewTarget)
  const saved = readContentMarkdown(git.blobs.get(git.entries.get(path).sha))
  assert.equal(saved.content, body)
  assert.equal(saved.data.title, "Changed title")
  assert.deepEqual(saved.data.custom, { trial: "004" })
})

test("category deletion counts logically assigned drafts and document deletion blocks links", async () => {
  const path = "content/physical-ai/first.md"
  const git = fakeGit(defaults, {
    [path]: "---\ntitle: First\n---\nSome content.",
    "content/wiki/draft.md": "---\ntitle: Draft\ndraft: true\ncategoryId: projects\n---\n[[first]]",
  })
  await assert.rejects(
    changeStructure(
      git.api,
      {
        ...(await expected(git)),
        kind: "category",
        operation: "remove",
        id: "projects",
        dryRun: true,
      },
      previewTarget,
    ),
    { status: 409 },
  )
  await assert.rejects(
    changeDocument(
      git.api,
      { ...(await expected(git)), path, revision: git.entries.get(path).sha, dryRun: true },
      previewTarget,
      "delete",
    ),
    { status: 409 },
  )
  assert.equal(git.writes.length, 0)
})

test("deletion protects singular aliases, physical routes and references to owned attachments", async () => {
  const path = "content/physical-ai/first.md"
  for (const link of [
    "[Old link](/blog/legacy/first#section)",
    "[[legacy/first#section]]",
    "[Old physical path](/blog/physical-ai/first)",
    "[Vault-relative path](physical-ai/first#section)",
    "[Relative path from moved article](../physical-ai/first.md#section)",
    "![Image][shared]\n\n[shared]: /blog/physical-ai/media/first/a.png",
    "![[physical-ai/media/first/a.png]]",
  ]) {
    const git = fakeGit(defaults, {
      [path]: "---\ntitle: First\nalias: legacy/first\npermalink: stable/first\n---\nSample",
      "content/wiki/links.md": "---\ntitle: Links\npermalink: relocated/deep/links\n---\n" + link,
    })
    await assert.rejects(
      changeDocument(
        git.api,
        { ...(await expected(git)), path, revision: git.entries.get(path).sha, dryRun: true },
        previewTarget,
        "delete",
      ),
      { status: 409 },
    )
    assert.equal(git.writes.length, 0)
  }
})

test("deletion treats wiki links in code examples as literals but keeps real references", async () => {
  const path = "content/physical-ai/first.md"
  const examples = [
    "Inline example: `[[legacy/first]]`.",
    "",
    "```markdown",
    "![[physical-ai/media/first/a.png]]",
    "[[legacy/first]]",
    "```",
  ].join("\n")
  async function review(suffix) {
    const git = fakeGit(defaults, {
      [path]: "---\ntitle: First\nalias: legacy/first\n---\nSample",
      "content/wiki/examples.md": examples + suffix,
    })
    return changeDocument(
      git.api,
      { ...(await expected(git)), path, revision: git.entries.get(path).sha, dryRun: true },
      previewTarget,
      "delete",
    )
  }
  assert.ok((await review("")).confirmation)
  await assert.rejects(review("\n\n[[legacy/first|`First` reference]]"), { status: 409 })
})

test("deletion does not block an unrelated article with the same media-owner slug", async () => {
  const path = "content/physical-ai/first.md"
  const git = fakeGit(defaults, {
    [path]: "---\ntitle: First\n---\nSample",
    "content/wiki/first.md": "---\ntitle: Other first\n---\nAnother note",
    "content/wiki/links.md":
      "---\ntitle: Links\n---\n![Sibling](/blog/wiki/media/first/photo.png)\n\n![Remote](https://example.com/blog/physical-ai/media/first/photo.png)",
  })
  await apply(git, changeDocument, { path, revision: git.entries.get(path).sha }, "delete")
  assert.ok(!git.entries.has(path))
  assert.ok(git.entries.has("content/wiki/first.md"))
})

test("registry sibling drag reorders atomically and blocks path/alias overlap", async () => {
  const git = fakeGit(defaults, {
    "content/wiki/old.md": "---\ntitle: Old\nalias: old-notes\n---\nExisting",
  })
  const reordered = await apply(git, changeStructure, {
    kind: "category",
    operation: "place",
    id: "projects",
    siblingId: "physical-ai",
    placement: "before",
  })
  const order = Object.fromEntries(
    reordered.registry.categories.map((item) => [item.id, item.order]),
  )
  assert.ok(order.projects < order["physical-ai"])
  const currentWrites = git.writes.length
  await assert.rejects(
    changeStructure(
      git.api,
      {
        ...(await expected(git)),
        dryRun: true,
        kind: "category",
        operation: "save",
        id: "old-notes",
        value: {
          name: "Old Notes",
          description: "",
          order: 60,
          enabled: true,
          nav: true,
          path: "content/old-notes",
          urlPath: "old-notes",
          sourceId: "blog",
          parentId: null,
        },
      },
      previewTarget,
    ),
    { status: 409 },
  )
  assert.equal(git.writes.length, currentWrites)
})

test("private drafts never write blobs and recreation receives a new identity", async () => {
  const git = fakeGit()
  const article = {
    category: "physical-ai",
    slug: "replaceable",
    title: "Replaceable",
    tags: [],
    markdown: "Fixture text",
  }
  await assert.rejects(
    publish(git.api, { ...article, metadata: { draft: true } }, 0, previewTarget),
    { status: 400 },
  )
  assert.equal(git.writes.length, 0)
  const first = await publish(git.api, article, 0, previewTarget)
  const firstId = (await listNotes(git.api))[0].contentId
  await apply(git, changeDocument, { path: first.path, revision: first.revision }, "delete")
  assert.equal(git.entries.has(first.path), false)
  const recreated = await publish(git.api, article, 0, previewTarget)
  assert.equal(recreated.path, first.path)
  assert.equal(recreated.route, first.route)
  assert.notEqual((await listNotes(git.api))[0].contentId, firstId)
})

test("an attachment collision rejects the complete batch before uploading any blob", async () => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgCrn3HwAD5AI8m8jpWgAAAABJRU5ErkJggg=="
  const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
  const input = { category: "physical-ai", slug: "new-article", title: "New article", tags: [] }
  const first = attachment({ ...input, bytes: png }, defaults).relative
  const second = attachment({ ...input, bytes: gif }, defaults).relative
  const git = fakeGit(defaults, { ["content/physical-ai/" + second.slice(2)]: "another file" })
  await assert.rejects(
    publish(
      git.api,
      {
        ...input,
        markdown: "![First](" + first + ")\n\n![Second](" + second + ")",
        images: [png, gif],
      },
      0,
      previewTarget,
    ),
    { status: 409, message: /콘텐츠 검증/ },
  )
  assert.deepEqual(git.writes, [])
})
