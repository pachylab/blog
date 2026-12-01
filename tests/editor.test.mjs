import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { readContentMarkdown } from "../tools/content/frontmatter.mjs"
import { fixtureRegistry } from "./helpers/content-registry.mjs"
import { addReferencePages, articleBody, installQuartzFixture } from "./helpers/quartz-fixture.mjs"

test("local editor gates writes, checks revisions, and keeps content after build failure", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "pachylab-editor-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync("git", ["init", "--quiet", "-b", "codex/mvp"], { cwd: root })
  await addReferencePages(root)
  await copyFile(new URL("../.gitattributes", import.meta.url), path.join(root, ".gitattributes"))
  const git = (...args) => execFileSync("git", args, { cwd: root })
  git("config", "core.autocrlf", "true")
  git("config", "user.name", "Fixture")
  git("config", "user.email", "fixture@example.invalid")

  const registryFile = path.join(root, "content-registry.json")
  const registry = fixtureRegistry()
  const source = registry.sources[0]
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
  git("add", ".gitattributes", "content-registry.json")
  git("commit", "--quiet", "-m", "Registry fixture")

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
    markdown: "",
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
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgCrn3HwAD5AI8m8jpWgAAAABJRU5ErkJggg==",
    "base64",
  )
  const corrupted = Buffer.from(png)
  corrupted[corrupted.length - 5] ^= 1
  const invalidImage = await request("upload", { ...note, bytes: corrupted.toString("base64") })
  assert.equal(invalidImage.status, 400)
  assert.equal((await invalidImage.json()).issue.rule, "attachment-format")
  const upload = await request("upload", { ...note, bytes: png.toString("base64") })
  assert.equal(upload.status, 200)
  const attached = (await upload.json()).markdown.match(/!\[\]\(([^)]+)\)/)[1]
  const digest = createHash("sha256").update(png).digest("hex")
  assert.ok(attached.endsWith(digest.slice(0, 32) + ".png"))
  note.markdown = articleBody(attached, "\r\n")
  const saved = await request("save", note)
  assert.equal(saved.status, 200)
  const savedNote = await saved.json()
  const { revision } = savedNote
  assert.equal((await request("save", note)).status, 409)
  assert.equal((await request("commit", { ...note, revision })).status, 422)
  const file = path.join(root, savedNote.path)
  const raw = await readFile(file, "utf8")
  assert.equal(readContentMarkdown(raw).content, note.markdown)
  async function get(endpoint) {
    return fetch(origin + "/api/" + endpoint, { headers: { Cookie: session } })
  }
  const query = "note?" + new URLSearchParams({ path: savedNote.path })
  const opened = await get(query)
  assert.equal(opened.status, 200)
  assert.deepEqual(await opened.json(), savedNote)
  assert.equal(savedNote.markdown, note.markdown)

  // Exercise a legacy extension retained on the next editor save.
  await writeFile(file, raw.replace("---\n", "---\ncalibration: '002'\n"))
  const previous = await (await get(query)).json()
  const before = await readFile(file)
  const invalid = await request("save", {
    ...note,
    path: previous.path,
    revision: previous.revision,
    markdown: "Heading\n\n<aside>Not Markdown</aside>",
  })
  assert.equal(invalid.status, 400)
  assert.deepEqual((await invalid.json()).issue, { file: previous.path, line: 3, rule: "html" })
  assert.deepEqual(await readFile(file), before)
  const edited = note.markdown + "\n\n수정한 마지막 줄"
  const update = await request("save", {
    ...note,
    path: savedNote.path,
    revision: previous.revision,
    title: "개정 Motion Planning",
    markdown: edited,
  })
  assert.equal(update.status, 200)
  const changed = await update.json()
  assert.equal(changed.markdown, edited)
  assert.equal(changed.metadata.calibration, "002")
  assert.equal(changed.contentId, savedNote.contentId)
  assert.deepEqual(await (await get(query)).json(), changed)
  const after = await readFile(file)
  assert.equal(readContentMarkdown(after).content, edited)
  assert.ok(after.subarray(-Buffer.byteLength(edited)).equals(Buffer.from(edited)))

  // The first preflight above failed without a Quartz installation. It left the save and
  // index intact, so the same revision can be built and committed once Quartz is available.
  assert.equal(git("diff", "--cached", "--name-only").toString(), "")
  await installQuartzFixture(root)
  const published = await request("commit", { path: changed.path, revision: changed.revision })
  const receipt = await published.json()
  assert.equal(published.status, 200, receipt.error)
  assert.equal(git("rev-parse", "HEAD").toString().trim(), receipt.sha)
  t.diagnostic("Isolated local editor commit " + receipt.sha + ", image SHA-256 " + digest)
  assert.deepEqual(git("show", receipt.sha + ":" + changed.path), after)
  const mediaPath = path.posix.join(path.posix.dirname(changed.path), attached)
  assert.deepEqual(git("show", receipt.sha + ":" + mediaPath), png)
  assert.deepEqual(
    git("diff-tree", "--no-commit-id", "--name-only", "-r", receipt.sha)
      .toString()
      .trim()
      .split("\n")
      .sort(),
    [changed.path, mediaPath].sort(),
  )
  const structure = await (await get("structure")).json()
  assert.ok(structure.templates.experiment.body.includes("가설"))
  assert.ok(structure.registry.categories.some((entry) => entry.id === "sensors"))
  const template = { title: "실험 절차", body: "## 준비물\n\n준비  \r\n측정\n" }
  await writeFile(
    path.join(root, "content-templates.json"),
    JSON.stringify({ experiment: template }),
  )
  const refreshedTemplates = (await (await get("structure")).json()).templates
  assert.deepEqual(refreshedTemplates.experiment, template)
  assert.deepEqual(refreshedTemplates.concept, structure.templates.concept)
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
