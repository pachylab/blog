import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { check, resolveConfig } from "prettier"
import matter from "gray-matter"
import { articleBody, literalCode } from "./helpers/quartz-fixture.mjs"

test("local editor gates writes, checks revisions, and keeps content after build failure", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "pachylab-editor-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync("git", ["init", "--quiet", "-b", "codex/mvp"], { cwd: root })
  await mkdir(path.join(root, "content"))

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
    markdown: articleBody("./media/motion-planning/fixture.jpg"),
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
  const savedNote = await saved.json()
  const { revision } = savedNote
  assert.equal((await request("save", note)).status, 409)
  assert.equal((await request("commit", { ...note, revision })).status, 422)
  const file = path.join(root, "content/physical-ai/motion-planning.md")
  const raw = await readFile(file, "utf8")
  const filepath = fileURLToPath(
    new URL("../content/physical-ai/motion-planning.md", import.meta.url),
  )
  assert.ok(await check(raw, { ...(await resolveConfig(filepath)), filepath }))
  const opened = await fetch(origin + "/api/note?category=physical-ai&slug=motion-planning", {
    headers: { Cookie: session },
  })
  const reopened = await opened.json()
  assert.equal(opened.status, 200)
  assert.deepEqual(reopened, savedNote)
  assert.equal(reopened.markdown, matter(raw).content)
  assert.ok(reopened.markdown.includes(literalCode))
  assert.ok(reopened.markdown.includes("첫째 줄  \nSecond line."))
  assert.equal((await request("logout", {})).status, 200)
  assert.equal((await request("save", { ...note, revision })).status, 401)
})
