import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { registryPath, registry as defaults } from "../tools/content/registry.mjs"
import { listNotes, openNote, publish } from "../tools/web/content.mjs"
import { changeDocument, changeStructure, getStructure } from "../tools/web/online-structure.mjs"
import { gitRoot, previewTarget } from "../tools/web/targets.mjs"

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
  const body = "## Keep this heading\n\n![Diagram](./diagram.svg)\n"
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
  assert.ok(text.endsWith(body))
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
    "[Old physical path](/blog/physical-ai/first)",
    "![Image][shared]\n\n[shared]: /blog/physical-ai/media/first/a.png",
    "![[physical-ai/media/first/a.png]]",
  ]) {
    const git = fakeGit(defaults, {
      [path]: "---\ntitle: First\nalias: legacy/first\npermalink: stable/first\n---\nSample",
      "content/wiki/links.md": "---\ntitle: Links\n---\n" + link,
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
