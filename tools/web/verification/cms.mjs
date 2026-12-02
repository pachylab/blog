import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import serve from "serve-handler"
import { chromium } from "playwright"
import { fixtureRegistryBlob } from "../../../tests/helpers/content-registry.mjs"
import { createAdmin } from "../../../api/admin.js"
import { repositoryId } from "../content.mjs"
import { verifyStructure } from "./structure.mjs"
import { setImage } from "./demo.mjs"
import { verifyGitTemplate } from "./templates.mjs"

const fakeOrigin = "https://cms-test.invalid"
const base = "/repos/pachylab/blog"
const owner = { id: 262262308, login: "mock-administrator" }
const file = "content/physical-ai/sensors/test-article.md"
const target = "/blog/physical-ai/sensors/test-article"
const fakeToken = "ghu_isolated_mock_token"
const hash = (value) => createHash("sha1").update(JSON.stringify(value)).digest("hex")
const json = (value, status = 200) => Response.json(value, { status })
const failedVerifySteps = {
  contentValidationFailed: "Validate content registry and documents",
  markdownFormatFailed: "Check content Markdown formatting",
  buildFailed: "Build Quartz preview",
}

const blobs = new Map()
const trees = new Map()
const commits = new Map()
let head
let publication = "queued"
let calls = []

function blob(content) {
  const sha = hash(content)
  blobs.set(sha, { encoding: "base64", content })
  return sha
}

function tree(entries) {
  const sha = hash(entries)
  trees.set(sha, entries)
  return sha
}

function commit(value) {
  const sha = hash(value)
  commits.set(sha, value)
  return sha
}

function addRemoteEdit(body = "\n서로 다른 원격 본문\n") {
  const { tree: currentTree } = commits.get(head)
  const entries = trees.get(currentTree)
  const raw = Buffer.from("---\ntitle: 글 제목\nmodified: 2026-01-03\n---\n" + body)
  head = commit({
    message: "Test concurrent remote edit",
    tree: tree(
      entries.map((entry) =>
        entry.path === file ? { ...entry, sha: blob(raw.toString("base64")) } : entry,
      ),
    ),
    parents: [head],
  })
}

async function request(url, options) {
  const location = new URL(url)
  const path = location.pathname
  const method = options.method ?? "GET"
  if (location.origin === fakeOrigin) {
    if (path === "/blog/build-version.json")
      return json({ revision: publication === "published" ? head : "0".repeat(40) })
    if (path === target) return new Response(null, { headers: { "Content-Type": "text/html" } })
    assert.fail("Unexpected mock preview request: " + path)
  }
  if (location.origin === "https://github.com" && path === "/login/oauth/access_token") {
    assert.equal(options.body.get("redirect_uri"), fakeOrigin + "/api/admin")
    assert.equal(options.body.get("repository_id"), String(repositoryId))
    return json({ access_token: fakeToken, expires_in: 28800 })
  }
  assert.equal(location.origin, "https://api.github.com")
  assert.equal(options.headers.Authorization, "Bearer " + fakeToken)
  calls.push([method, path])
  if (path === "/user") return json(owner)
  if (path === "/repositories/" + repositoryId) {
    return json({
      id: repositoryId,
      full_name: "pachylab/blog",
      owner,
      permissions: { push: true },
    })
  }
  if (path === "/user/installations") {
    return json({
      installations: [
        {
          id: 11,
          account: owner,
          repository_selection: "selected",
          permissions: { contents: "write", actions: "read" },
        },
      ],
    })
  }
  if (path === "/user/installations/11/repositories") {
    return json({ total_count: 1, repositories: [{ id: repositoryId }] })
  }

  assert.ok(path.startsWith(base + "/"), path)
  const relative = path.slice(base.length)
  const data = options.body ? JSON.parse(options.body) : undefined
  if (relative === "/git/ref/heads/codex/mvp") return json({ object: { sha: head } })
  if (relative.startsWith("/git/commits/")) {
    const value = commits.get(relative.split("/").at(-1))
    return json({ ...value, tree: { sha: value.tree } })
  }
  if (relative.startsWith("/git/blobs/")) return json(blobs.get(relative.split("/").at(-1)))
  if (relative.startsWith("/git/trees/")) {
    const entries = trees.get(relative.split("/").at(-1))
    return json({
      tree: entries.map((entry) => ({
        ...entry,
        size: Buffer.from(blobs.get(entry.sha).content, "base64").length,
      })),
      truncated: false,
    })
  }
  if (relative === "/git/blobs" && method === "POST") return json({ sha: blob(data.content) }, 201)
  if (relative === "/git/trees" && method === "POST") {
    const oldEntries = trees.get(data.base_tree)
    const newPaths = new Set(data.tree.map((value) => value.path))
    return json(
      {
        sha: tree([
          ...oldEntries.filter((value) => !newPaths.has(value.path)),
          ...data.tree.filter((entry) => entry.sha !== null),
        ]),
      },
      201,
    )
  }
  if (relative === "/git/commits" && method === "POST") return json({ sha: commit(data) }, 201)
  if (relative === "/git/refs/heads/codex/mvp" && method === "PATCH") {
    assert.equal(data.force, false)
    if (commits.get(data.sha).parents[0] !== head) return json({ message: "non-fast-forward" }, 422)
    head = data.sha
    return json({ object: { sha: head } })
  }
  if (relative === "/actions/workflows/mvp-verify.yml/runs") {
    assert.equal(location.searchParams.get("branch"), "codex/mvp")
    if (publication === "queued") return json({ workflow_runs: [] })
    return json({
      workflow_runs: [
        {
          id: 101,
          head_sha: location.searchParams.get("head_sha"),
          head_branch: "codex/mvp",
          status: "completed",
          conclusion:
            Object.hasOwn(failedVerifySteps, publication) ||
            ["credentialsRequired", "deploymentFailed"].includes(publication)
              ? "failure"
              : "success",
          run_attempt: 1,
        },
      ],
    })
  }
  if (relative === "/actions/runs/101/jobs") {
    const build = Object.hasOwn(failedVerifySteps, publication) ? "failure" : "success"
    const deploy = ["credentialsRequired", "deploymentFailed"].includes(publication)
      ? "failure"
      : "success"
    return json({
      jobs: [
        {
          name: "verify",
          id: 101,
          status: "completed",
          conclusion: build,
          steps: [
            {
              name: failedVerifySteps[publication] ?? "Build Quartz preview",
              conclusion: build,
            },
          ],
        },
        {
          name: "deploy-preview",
          id: 102,
          status: "completed",
          conclusion: deploy,
          steps: [
            {
              name: "Require Vercel preview token",
              conclusion: publication === "credentialsRequired" ? "failure" : "success",
            },
            { name: "Deploy verified revision to Vercel Preview", conclusion: deploy },
          ],
        },
        { name: "remote-browser", id: 103, status: "completed", conclusion: "success" },
      ],
    })
  }
  assert.fail("Unexpected mock GitHub API call: " + method + " " + path)
}

const registry = fixtureRegistryBlob()
blobs.set(registry.entry.sha, registry.blob)
head = commit({ tree: tree([registry.entry]), parents: [] })
const initialHead = head
const handler = createAdmin({
  env: {
    PACHYLAB_WEB_ORIGIN: fakeOrigin,
    PACHYLAB_GITHUB_APP_CLIENT_ID: "isolated-app",
    PACHYLAB_GITHUB_APP_CLIENT_SECRET: "isolated-secret",
    PACHYLAB_CMS_SESSION_KEY: randomBytes(32).toString("base64url"),
  },
  request,
})
const server = createServer(async (req, res) => {
  if (req.url.startsWith("/blog/physical-ai/sensors/media/test-article/")) {
    const asset = trees
      .get(commits.get(head).tree)
      .find((item) => "/blog/" + item.path.slice(8) === req.url)
    if (asset) {
      res.writeHead(200, { "Content-Type": "image/png" })
      return res.end(Buffer.from(blobs.get(asset.sha).content, "base64"))
    }
  }
  if (new URL(req.url, fakeOrigin).pathname === "/api/admin") {
    req.headers.host = new URL(fakeOrigin).host
    if (req.headers.origin === origin) req.headers.origin = fakeOrigin
    return handler(req, res)
  }
  if (/^\/blog\/static\/(mermaid|katex\/fonts)\//.test(req.url)) {
    res.setHeader("Access-Control-Allow-Origin", "*")
  }
  if (req.url === "/admin-frame") {
    res.setHeader("Content-Security-Policy", "sandbox allow-scripts; frame-ancestors 'self'")
    res.setHeader("X-Frame-Options", "SAMEORIGIN")
  }
  return serve(req, res, { public: "public" })
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const origin = "http://localhost:" + server.address().port
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PACHYLAB_CHROMIUM,
})
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  const evidence = process.env.PACHYLAB_BROWSER_EVIDENCE
  if (evidence) await mkdir(evidence, { recursive: true })
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (entry) => {
    if (entry.type() !== "error" || entry.text().includes("409")) return
    if (
      entry.location().url === origin + "/api/admin?action=publish" &&
      /\b(400|422)\b/.test(entry.text())
    )
      return
    errors.push(entry.text())
  })
  await page.context().route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    errors.push("Unexpected browser destination: " + route.request().url())
    return route.abort()
  })

  const login = await page.request.get(origin + "/api/admin?action=login", { maxRedirects: 0 })
  assert.equal(login.status(), 303)
  const state = new URL(login.headers().location).searchParams.get("state")
  const callback = await page.request.get(origin + "/api/admin?code=mock&state=" + state, {
    maxRedirects: 0,
  })
  assert.equal(callback.headers().location, "/api/admin")
  const cookies = await page.context().cookies()
  assert.equal(cookies.length, 1)
  assert.equal(cookies[0].httpOnly, true)

  assert.equal((await page.goto(origin + "/api/admin"))?.status(), 200)
  await page.getByRole("heading", { name: "게시글", exact: true }).waitFor()
  assert.equal(await page.getByRole("heading", { level: 1, name: "글 편집" }).count(), 1)
  await page.getByRole("button", { name: "새 글", exact: true }).click()
  assert.equal(await page.locator("#library").isVisible(), false)
  await page.getByRole("button", { name: "나란히", exact: true }).click()
  await page.locator("#title").fill("글 제목")
  await page.locator("#slug").fill("test-article")
  await page.locator("#subcategory").fill("sensors")
  await page.locator("#tags").fill("robotics, 센서")
  const editor = page.locator("#markdown")
  await editor.fill(
    [
      "모의 저장",
      "=========",
      "",
      "본문 검색용 단서  ",
      "다음 줄",
      "",
      "*   하나",
      "*   둘",
      "",
      "",
      "| 순서 | 측정값 |",
      "|---|---|",
      "| 01 | 0 |",
      "",
      "~~~text",
      "  측정 = 0  ",
      "~~~",
      "",
    ].join("\n"),
  )
  await setImage(page, "picker")
  await page.frameLocator("#preview").locator("img").waitFor()
  const authored = await editor.inputValue()
  const invalid = authored + "\n[보관 파일](ftp://example.org/archive)"
  const badLine = invalid.split("\n").length
  await editor.fill(invalid)
  const validation = page.waitForResponse(
    (r) => r.url() === origin + "/api/admin?action=publish" && r.request().method() === "POST",
  )
  await page.locator("#commit").click()
  const rejection = await validation
  assert.ok([400, 422].includes(rejection.status()))
  const problem = await rejection.json()
  assert.equal(problem.kind, "contentValidation")
  assert.equal(problem.issue.file, file)
  assert.equal(problem.issue.line, badLine)
  assert.equal(problem.issue.rule, "protocol")
  assert.ok(problem.error.includes("본문 " + badLine + "행"))
  await page.locator("#status").getByText(problem.error, { exact: true }).waitFor()
  assert.equal(await editor.inputValue(), invalid)
  assert.equal(await page.locator("#remove-images").isVisible(), true)
  assert.equal(await page.locator("#conflict").isVisible(), false)
  assert.equal(head, initialHead)
  if (evidence) {
    await page.locator("#status").scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(evidence, "admin-content-validation.png") })
  }
  await page.reload()
  await page.waitForFunction(
    (value) => document.querySelector("#markdown")?.value === value,
    invalid,
  )
  assert.equal(await page.locator("#remove-images").isVisible(), true)
  await editor.fill(authored)
  await page.locator("#commit").click()
  await page
    .getByText("GitHub에 저장했습니다. 빌드 대기 중입니다.")
    .waitFor({ timeout: 8000 })
    .catch(async (error) => {
      throw new Error(await page.locator("#status").innerText(), { cause: error })
    })
  const firstCommit = commits.get(head)
  assert.deepEqual(firstCommit.parents, [initialHead])
  assert.deepEqual(
    trees.get(firstCommit.tree).map((item) => item.path.split("/").slice(0, 4).join("/")),
    [registry.entry.path, "content/physical-ai/sensors/media", file],
  )
  assert.equal(calls.filter(([method]) => method === "PATCH").length, 1)

  await page.reload()
  await page.locator("#notes button").filter({ hasText: "글 제목" }).click()
  await page.waitForFunction(
    (value) => document.querySelector("#markdown")?.value === value,
    authored,
  )
  const savedImage = page.frameLocator("#preview").locator("img")
  await page.getByRole("button", { name: "나란히", exact: true }).click()
  await savedImage.waitFor()
  await savedImage.evaluate((image) => image.decode())
  assert.equal(await savedImage.evaluate((image) => image.naturalWidth), 8)
  if (evidence) {
    await editor.scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(evidence, "admin-reopened-markdown.png") })
  }

  publication = "contentValidationFailed"
  await page.locator("#check-publication").click()
  await page.getByText(/GitHub에 저장했습니다. 콘텐츠 검증에 실패했습니다/).waitFor()
  publication = "markdownFormatFailed"
  await page.locator("#check-publication").click()
  await page.getByText(/이전 워크플로의 게시글 Markdown 서식 검사에 실패했습니다/).waitFor()
  assert.equal(await page.locator("#publish-sha").innerText(), "GitHub 커밋 " + head)
  assert.equal(
    await page.locator("#actions-link").getAttribute("href"),
    "https://github.com/pachylab/blog/actions/runs/101",
  )
  assert.equal(await page.locator("#published-link").isVisible(), false)
  publication = "buildFailed"
  await page.locator("#check-publication").click()
  await page.getByText(/빌드에 실패했습니다/).waitFor()
  publication = "credentialsRequired"
  await page.locator("#check-publication").click()
  await page.getByText(/Vercel 토큰 설정을 기다리고 있습니다/).waitFor()
  publication = "deploymentFailed"
  await page.locator("#check-publication").click()
  await page.getByText(/미리보기 배포에 실패했습니다/).waitFor()
  publication = "published"
  await page.locator("#check-publication").click()
  await page.getByText("미리보기에 발행했습니다.").waitFor()
  assert.equal(await page.locator("#published-link").getAttribute("href"), fakeOrigin + target)

  await page.getByRole("button", { name: "글 목록 열기", exact: true }).click()
  await page.locator("#query").fill("본문 검색용 단서")
  await page.locator("#list-status").getByText("1개", { exact: true }).waitFor()
  await page.locator("#filter-category").selectOption("physical-ai")
  await page.getByRole("button", { name: /글 제목/ }).waitFor()
  await page.locator("#markdown").fill("병합 전에 내가 작성한 내용")
  addRemoteEdit()
  await page.locator("#commit").click()
  await page.getByText(/GitHub에 더 최신 글이 있습니다/).waitFor()
  await page.locator("#review-conflict").click()
  await page.locator("#latest-markdown").waitFor()
  assert.match(await page.locator("#latest-markdown").inputValue(), /서로 다른 원격 본문/)
  assert.equal(await page.locator("#markdown").inputValue(), "병합 전에 내가 작성한 내용")
  page.once("dialog", (dialog) => dialog.accept())
  await page.locator("#resolve-conflict").click()
  await page.getByText(/저장 기준을 최신 버전으로 변경했습니다/).waitFor()
  await page.locator("#markdown").fill("서로 다른 원격 본문\n\n병합 전에 내가 작성한 내용")
  await page.locator("#commit").click()
  await page.getByText("GitHub에 저장했습니다.", { exact: true }).waitFor()
  const post = trees.get(commits.get(head).tree).find((entry) => entry.path === file)
  const markdown = Buffer.from(blobs.get(post.sha).content, "base64").toString()
  assert.match(markdown, /서로 다른 원격 본문/)
  assert.match(markdown, /병합 전에 내가 작성한 내용/)
  assert.equal(calls.filter(([method]) => method === "PATCH").length, 2)
  assert.ok(!(await page.evaluate(() => JSON.stringify(sessionStorage))).includes(fakeToken))
  await verifyStructure(page, {
    file,
    target,
    evidence,
    countRefUpdates: () => calls.filter(([method]) => method === "PATCH").length,
  })
  const mixed = "\r\n첫 줄\n둘째 줄  \r\n마지막 줄"
  addRemoteEdit(mixed)
  const mixedPage = await context.newPage()
  try {
    await mixedPage.goto(origin + "/api/admin")
    await mixedPage.locator("#notes button").filter({ hasText: "글 제목" }).click()
    const body = mixedPage.locator("#markdown")
    await mixedPage.waitForFunction(() =>
      document.querySelector("#markdown").value.includes("둘째 줄"),
    )
    await body.focus()
    await body.evaluate((field) => {
      const start = field.value.indexOf("둘")
      field.setSelectionRange(start, start + 1)
    })
    await mixedPage.keyboard.insertText("두")
    const saved = mixedPage.waitForResponse(
      (r) => new URL(r.url()).searchParams.get("action") === "publish",
    )
    await mixedPage.locator("#commit").click()
    assert.equal((await saved).status(), 200)
    const opened = await mixedPage.request.get(
      origin + "/api/admin?" + new URLSearchParams({ action: "note", path: file }),
    )
    assert.equal((await opened.json()).markdown, mixed.replace("둘", "두"))
    publication = "queued"
    const filesBeforeTemplate = new Map(
      trees.get(commits.get(head).tree).map((entry) => [entry.path, entry.sha]),
    )
    await verifyGitTemplate(mixedPage, origin, evidence)
    const filesAfterTemplate = new Map(
      trees.get(commits.get(head).tree).map((entry) => [entry.path, entry.sha]),
    )
    const allPaths = new Set([...filesBeforeTemplate.keys(), ...filesAfterTemplate.keys()])
    assert.deepEqual(
      [...allPaths]
        .filter((file) => filesBeforeTemplate.get(file) !== filesAfterTemplate.get(file))
        .sort(),
      ["content-templates.json", "content/physical-ai/browser-template-note.md"],
    )
  } finally {
    await mixedPage.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    "Mock CMS browser passed: scoped mock login, search, one-commit image + Markdown, build and deploy failures, exact live URL, conflict and merge.",
  )
} finally {
  await browser.close()
  server.close()
}
