import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

test("local editor gates writes, checks revisions, and keeps content after build failure", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "pachylab-editor-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync("git", ["init", "--quiet", "-b", "codex/mvp"], { cwd: root })
  await mkdir(path.join(root, "content"))

  const registryFile = path.join(root, "content-registry.json")
  const source = {
    id: "blog",
    name: "Fixture",
    description: "",
    order: 1,
    enabled: true,
    repository: "pachylab/blog",
    repositoryId: 1247492506,
    branches: { preview: "codex/mvp", production: "v4" },
    root: "content",
    urlPrefix: "",
    access: "edit",
    publish: true,
  }
  const registry = {
    version: 1,
    sources: [source],
    categories: ["physical-ai", "projects"].map((id) => ({
      id,
      name: id,
      description: "",
      order: 1,
      enabled: true,
      sourceId: "blog",
      nav: true,
      parentId: null,
      path: "content/" + id,
      urlPath: id,
    })),
  }
  registry.sources.push({
    ...source,
    id: "lab",
    name: "Local Lab",
    root: "content/laboratory",
    urlPrefix: "lab",
  })
  registry.sources.push({
    ...source,
    id: "library",
    name: "Archive",
    root: "content/library",
    urlPrefix: "archive",
    access: "read",
  })
  registry.categories.push({
    ...registry.categories[0],
    id: "sensors",
    name: "센서",
    sourceId: "lab",
    path: "content/laboratory/instruments",
    urlPath: "research/sensors",
    parentId: "physical-ai",
  })
  await writeFile(registryFile, JSON.stringify(registry))
  execFileSync("git", ["add", "content-registry.json"], { cwd: root })
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Registry fixture",
    ],
    { cwd: root },
  )

  const socket = createServer()
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve))
  const port = socket.address().port
  await new Promise((resolve) => socket.close(resolve))
  const origin = "http://127.0.0.1:" + port
  const password = randomBytes(24).toString("hex")
  const command = fileURLToPath(new URL("../tools/editor/server.mjs", import.meta.url))
  const processHandle = spawn(process.execPath, [command], {
    cwd: root,
    env: { ...process.env, PACHYLAB_EDITOR_PASSWORD: password, PACHYLAB_EDITOR_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  })
  t.after(async () => {
    if (processHandle.exitCode === null && processHandle.signalCode === null) {
      const closed = new Promise((resolve) => processHandle.once("exit", resolve))
      processHandle.kill()
      await closed
    }
  })
  let stderr = ""
  processHandle.stderr.on("data", (chunk) => {
    stderr += chunk.toString()
  })
  let ready = false
  for (let n = 0; !ready && n < 80; n++) {
    ready = await fetch(origin + "/api/session")
      .then((res) => res.ok)
      .catch(() => false)
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(ready, stderr)

  let session = ""
  function request(endpoint, value, source = origin) {
    return fetch(origin + "/api/" + endpoint, {
      method: "POST",
      headers: { Origin: source, "Content-Type": "application/json", Cookie: session },
      body: JSON.stringify(value),
    })
  }
  const note = {
    category: "physical-ai",
    slug: "motion-planning",
    title: "Motion Planning",
    tags: ["robotics"],
    markdown: "# Waypoints",
    revision: null,
  }
  assert.equal((await request("save", note)).status, 401)
  assert.equal((await request("login", { password }, "https://example.invalid")).status, 403)
  assert.equal((await request("login", { password: "wrong" })).status, 401)
  const login = await request("login", { password })
  assert.equal(login.status, 200)
  const cookie = login.headers.get("set-cookie")
  assert.match(cookie, /HttpOnly; SameSite=Strict/)
  session = cookie.split(";")[0]
  assert.equal((await request("save", { ...note, slug: "../invalid" })).status, 400)
  assert.equal((await request("save", { ...note, markdown: "<p>Raw markup</p>" })).status, 400)
  const saved = await request("save", note)
  assert.equal(saved.status, 200)
  const { revision } = await saved.json()
  assert.equal((await request("save", note)).status, 409)
  assert.equal((await request("commit", { ...note, revision })).status, 422)
  const file = path.join(root, "content/physical-ai/motion-planning.md")
  assert.match(await readFile(file, "utf8"), /# Waypoints/)
  async function get(endpoint) {
    return fetch(origin + "/api/" + endpoint, { headers: { Cookie: session } })
  }
  const structure = await (await get("structure")).json()
  assert.ok(structure.templates.experiment.body.includes("가설"))
  assert.ok(structure.registry.categories.some((entry) => entry.id === "sensors"))
  const local = await request("save", {
    ...note,
    category: "sensors",
    metadata: { type: "experiment", series: "Research" },
  })
  assert.equal(local.status, 200)
  const created = await local.json()
  assert.equal(created.path, "content/laboratory/instruments/motion-planning.md")
  assert.equal(created.url, "/blog/research/sensors/motion-planning")
  assert.equal(created.sourceId, "lab")
  const moved = await request("save", {
    ...note,
    path: created.path,
    categoryId: "projects",
    revision: created.revision,
  })
  assert.equal(moved.status, 200)
  const updated = await moved.json()
  assert.equal(updated.url, created.url)
  assert.equal(updated.contentId, created.contentId)
  assert.equal(updated.metadata.type, "experiment")
  assert.equal(updated.category, "projects")
  const list = await (await get("notes")).json()
  assert.deepEqual(list.find((entry) => entry.path === created.path)?.category, "projects")
  const archive = "content/library/archived.md"
  await mkdir(path.join(root, "content/library"), { recursive: true })
  await writeFile(path.join(root, archive), "# Read only\n")
  const archived = await (await get("note?" + new URLSearchParams({ path: archive }))).json()
  assert.equal(archived.writable, false)
  assert.equal(
    (await request("save", { ...note, path: archive, revision: archived.revision })).status,
    403,
  )
  assert.equal((await request("upload", { path: archive, bytes: "AAAA" })).status, 403)
  await writeFile(
    registryFile,
    JSON.stringify({
      version: 1,
      sources: registry.sources.filter((entry) => entry.id === "lab"),
      categories: [
        { ...registry.categories.find((entry) => entry.id === "sensors"), parentId: null },
      ],
    }),
  )
  assert.equal(
    (await request("save", { ...note, path: archive, revision: archived.revision })).ok,
    false,
  )
  registry.categories.find((entry) => entry.id === "physical-ai").enabled = false
  await writeFile(registryFile, JSON.stringify(registry))
  assert.ok(!(await (await get("structure")).json()).writableCategories.includes("sensors"))
  assert.equal(
    (await request("save", { ...note, category: "sensors", slug: "hidden-child" })).status,
    400,
  )
  registry.sources.find((entry) => entry.id === "lab").enabled = false
  await writeFile(registryFile, JSON.stringify(registry))
  assert.equal(
    (await request("save", { ...note, path: created.path, revision: updated.revision })).ok,
    false,
  )
  await rm(registryFile)
  assert.equal((await get("structure")).status, 422)
  assert.equal((await request("save", { ...note, slug: "missing-registry" })).status, 422)
  assert.equal((await request("logout", {})).status, 200)
  assert.equal((await request("save", { ...note, revision })).status, 401)
})
