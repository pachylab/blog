import { publication } from "../tools/web/publication.mjs"
import { previewTarget } from "../tools/web/targets.mjs"
import { fixtureRegistry, fixtureRegistryBlob } from "./helpers/content-registry.mjs"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { readContentMarkdown } from "../tools/content/frontmatter.mjs"
import { articleBody, checkPublishedTree } from "./helpers/quartz-fixture.mjs"
import { createAdmin } from "../api/admin.js"
import { attachment, preview, publish, repositoryId } from "../tools/web/content.mjs"

const origin = "https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app"
const SHA_A = "a".repeat(40)
const SHA_B = "b".repeat(40)
const SHA_C = "c".repeat(40)
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgCrn3HwAD5AI8m8jpWgAAAABJRU5ErkJggg=="
const root = "/repos/pachylab/blog"
const user = { id: 262262308, login: "pachylab" }
const env = {
  PACHYLAB_WEB_ORIGIN: origin,
  PACHYLAB_GITHUB_APP_CLIENT_ID: "test-client-id",
  PACHYLAB_GITHUB_APP_CLIENT_SECRET: "test-client-secret",
  PACHYLAB_CMS_SESSION_KEY: Buffer.alloc(32, 17).toString("base64url"),
}
const response = (body, status = 200) => Response.json(body, { status })

async function call(handler, path, options = {}) {
  const headers = {
    host: new URL(origin).host,
    origin: options.origin ?? origin,
    "content-type": "application/json",
    ...(options.cookie ? { cookie: options.cookie } : {}),
  }
  const outgoing = new Map()
  let result
  await handler(
    { url: path, method: options.method ?? "GET", headers, body: options.body },
    {
      setHeader(name, value) {
        outgoing.set(name.toLowerCase(), value)
      },
      writeHead(status, values) {
        result = { status, headers: outgoing }
        for (const [name, value] of Object.entries(values ?? {}))
          outgoing.set(name.toLowerCase(), value)
      },
      end(body) {
        if (body) {
          result.body = outgoing.get("content-type")?.startsWith("application/json")
            ? JSON.parse(body)
            : body
        }
      },
    },
  )
  return result
}

function mockAuth(account, hooks = {}) {
  return async (url, options) => {
    if (url === "https://github.com/login/oauth/access_token") {
      assert.equal(options.body.get("repository_id"), String(repositoryId))
      assert.ok(options.body.get("code_verifier"))
      hooks.inspectExchange?.(options.body)
      return response({ access_token: "ghu_testOnly", expires_in: 28800, scope: "" })
    }
    const path = new URL(url).pathname
    if (path === "/user") return response(account)
    if (path === "/repositories/" + repositoryId) {
      return response({
        id: repositoryId,
        full_name: "pachylab/blog",
        owner: user,
        permissions: { push: true },
      })
    }
    if (path === "/user/installations") {
      return response({
        installations: [
          {
            id: 11,
            account: user,
            repository_selection: "selected",
            permissions: { contents: "write", actions: "read" },
          },
        ],
      })
    }
    if (path === "/user/installations/11/repositories") {
      return response({ total_count: hooks.totalRepos ?? 1, repositories: [{ id: repositoryId }] })
    }
    if (path === "/applications/test-client-id/token" && options.method === "DELETE") {
      assert.equal(JSON.parse(options.body).access_token, "ghu_testOnly")
      return new Response(null, { status: 204 })
    }
    throw new Error("Unexpected request " + path)
  }
}

async function begin(handler) {
  const start = await call(handler, "/api/admin?action=login")
  assert.equal(start.status, 303)
  assert.match(start.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Lax/)
  const location = new URL(start.headers.get("location"))
  assert.equal(location.origin, "https://github.com")
  assert.equal(location.searchParams.get("client_id"), env.PACHYLAB_GITHUB_APP_CLIENT_ID)
  assert.equal(location.searchParams.get("code_challenge_method"), "S256")
  assert.equal(location.searchParams.get("redirect_uri"), origin + "/api/admin")
  return {
    state: location.searchParams.get("state"),
    challenge: location.searchParams.get("code_challenge"),
    cookie: start.headers.get("set-cookie").split(";")[0],
  }
}

test("unconfigured CMS cannot issue sessions or publish", async () => {
  const handler = createAdmin({
    env: {},
    request: () => assert.fail("No outbound request expected"),
  })
  const status = await call(handler, "/api/admin?action=session")
  assert.deepEqual(status.body, { enabled: false, authorized: false })
  assert.equal(
    (await call(handler, "/api/admin?action=publish", { method: "POST", body: {} })).status,
    503,
  )
})

test("CMS checks OAuth state, account, repo scope, cookie expiry and write origin", async () => {
  let now = 1_790_000_000_000
  const account = { ...user }
  const handler = createAdmin({ env, now: () => now, request: mockAuth(account) })
  const flow = await begin(handler)
  const invalid = await call(handler, "/api/admin?code=example&state=wrong", {
    cookie: flow.cookie,
  })
  assert.equal(invalid.headers.get("location"), "/api/admin?login_error=restart")
  const callback = await call(handler, "/api/admin?code=example&state=" + flow.state, {
    cookie: flow.cookie,
  })
  assert.equal(callback.headers.get("location"), "/api/admin")
  const cookies = callback.headers.get("set-cookie")
  assert.equal(cookies.length, 4)
  const issued = cookies.find((value) => value.startsWith("__Host-pachylab_session="))
  const cleared = cookies.filter((value) => value !== issued)
  assert.equal(cleared.length, 3)
  assert.ok(cleared.every((value) => value.includes("Max-Age=0")))
  assert.ok(issued)
  assert.match(issued, /HttpOnly; Secure; SameSite=Lax/)
  assert.ok(!issued.includes("ghu_testOnly"))
  const cookie = issued.split(";")[0]
  const status = await call(handler, "/api/admin?action=session", { cookie })
  assert.deepEqual(status.body, { enabled: true, authorized: true, login: "pachylab" })
  assert.equal(
    (
      await call(handler, "/api/admin?action=publish", {
        method: "POST",
        cookie,
        origin: "https://invalid.example",
        body: {},
      })
    ).status,
    403,
  )
  assert.equal(
    (await call(handler, "/api/admin?action=publish", { method: "POST", body: {} })).status,
    401,
  )
  const saveTemplate = (options) =>
    call(handler, "/api/admin?action=template", { method: "POST", body: {}, ...options })
  assert.equal((await saveTemplate({})).status, 401)
  assert.equal((await saveTemplate({ cookie, origin: "https://invalid.example" })).status, 403)
  account.id++
  assert.equal((await saveTemplate({ cookie })).status, 403)
  const logout = await call(handler, "/api/admin?action=logout", {
    method: "POST",
    cookie,
    body: {},
  })
  assert.equal(logout.status, 200)
  const expired = logout.headers.get("set-cookie")
  assert.equal(expired.length, 4)
  assert.ok(expired.every((value) => value.includes("Max-Age=0")))
  assert.ok(expired.some((value) => value.startsWith("__Host-pachylab_session=;")))
  now += 3_601_000
  assert.equal(
    (await call(handler, "/api/admin?action=session", { cookie })).body.authorized,
    false,
  )
})

test("CMS denies another account and a multi-repository installation", async () => {
  for (const [reason, request] of [
    ["account", mockAuth({ id: 82, login: "other" })],
    ["installation", mockAuth(user, { totalRepos: 2 })],
  ]) {
    const handler = createAdmin({ env, request })
    const flow = await begin(handler)
    const callback = await call(handler, "/api/admin?code=example&state=" + flow.state, {
      cookie: flow.cookie,
    })
    assert.equal(callback.headers.get("location"), "/api/admin?login_error=" + reason)
    assert.match(callback.headers.get("set-cookie"), /^__Host-pachylab_oauth=;/)
  }
})

test("OAuth cancellation and stale callbacks return the login page without a redirect loop", async () => {
  const handler = createAdmin({ env, request: () => assert.fail("No provider request expected") })
  const flow = await begin(handler)
  for (const [path, reason] of [
    ["/api/admin?error=access_denied&state=" + flow.state, "cancelled"],
    ["/api/admin?error=access", "restart"],
  ]) {
    const callback = await call(handler, path, { cookie: flow.cookie })
    assert.equal(callback.status, 303)
    const destination = callback.headers.get("location")
    assert.equal(destination, "/api/admin?login_error=" + reason)
    assert.match(callback.headers.get("set-cookie"), /^__Host-pachylab_oauth=;.*Max-Age=0$/)
    const login = await call(handler, destination)
    assert.equal(login.status, 200)
    assert.equal(login.headers.has("location"), false)
    assert.match(login.body, /관리자 로그인/)
  }
})

test("OAuth exchange trims pasted app credentials and preserves repository scope and PKCE", async () => {
  let fields
  const handler = createAdmin({
    env: {
      ...env,
      PACHYLAB_GITHUB_APP_CLIENT_ID: " test-client-id\n",
      PACHYLAB_GITHUB_APP_CLIENT_SECRET: "\ttest-client-secret\r\n",
    },
    request: mockAuth(user, {
      inspectExchange: (body) => {
        fields = body
      },
    }),
  })
  const flow = await begin(handler)
  const callback = await call(handler, "/api/admin?code=example&state=" + flow.state, {
    cookie: flow.cookie,
  })
  assert.equal(callback.status, 303)
  assert.equal(callback.headers.get("location"), "/api/admin")
  assert.equal(fields.get("client_id"), env.PACHYLAB_GITHUB_APP_CLIENT_ID)
  assert.equal(fields.get("client_secret"), env.PACHYLAB_GITHUB_APP_CLIENT_SECRET)
  assert.equal(fields.get("repository_id"), String(repositoryId))
  assert.equal(fields.get("redirect_uri"), origin + "/api/admin")
  assert.equal(
    createHash("sha256").update(fields.get("code_verifier")).digest("base64url"),
    flow.challenge,
  )
})

test("OAuth exchange failures expose only fixed reasons and do not issue a session", async (t) => {
  const warning = t.mock.method(console, "warn", () => {})
  const code = "private_returned_code"
  const secret = "private_returned_secret"
  const token = "ghu_synthetic_secret"
  const provider = (error, status) =>
    response({ error, error_description: "PRIVATE_DETAIL" }, status)
  const failures = [
    [provider("incorrect_client_credentials", 200), "credentials"],
    [provider("incorrect_client_credentials", 401), "credentials"],
    [provider("redirect_uri_mismatch", 400), "callback"],
    [provider("bad_verification_code", 200), "code"],
    [provider("invalid_grant", 400), "code"],
    [provider("unverified_user_email", 403), "email"],
    [provider("repository_not_found", 200), "repository"],
    [provider("app_not_installed", 403), "installation"],
    [provider("installation_missing_access", 200), "installation"],
    [provider("some_new_condition", 200), "exchange", "some_new_condition"],
    [provider(code, 400), "exchange"],
    [provider(secret, 400), "exchange"],
    [provider(token, 400), "exchange"],
    [provider("PRIVATE prose\nwith details", 400), "exchange"],
    [provider("PRIVATE_PROVIDER_ERROR", 400), "exchange"],
    [new Response("PRIVATE_DETAIL", { status: 502 }), "upstream"],
    [new Response(null, { status: 429 }), "upstream"],
    [new Response("PRIVATE_DETAIL", { status: 200 }), "upstream"],
    [new Error("PRIVATE_NETWORK_DETAIL"), "upstream"],
  ]
  for (const [upstream, reason, providerCode] of failures) {
    const requests = []
    const handler = createAdmin({
      env: { ...env, PACHYLAB_GITHUB_APP_CLIENT_SECRET: secret },
      request: async (url, options) => {
        requests.push([url, options.body.get("repository_id")])
        if (upstream instanceof Error) throw upstream
        return upstream
      },
    })
    const flow = await begin(handler)
    const callback = await call(handler, "/api/admin?code=" + code + "&state=" + flow.state, {
      cookie: flow.cookie,
    })
    assert.deepEqual(requests, [
      ["https://github.com/login/oauth/access_token", String(repositoryId)],
    ])
    assert.equal(callback.status, 303)
    assert.equal(callback.headers.get("location"), "/api/admin?login_error=" + reason)
    assert.match(callback.headers.get("set-cookie"), /^__Host-pachylab_oauth=;.*Max-Age=0$/)
    assert.equal(callback.body, undefined)
    const logged = JSON.stringify(warning.mock.calls.at(-1)?.arguments)
    assert.ok(logged.includes(reason))
    if (providerCode) assert.ok(logged.includes("provider=" + providerCode))
    assert.ok(
      logged.includes(
        upstream instanceof Response ? "HTTP " + upstream.status : "no HTTP response",
      ),
    )
    for (const sensitive of ["PRIVATE", code, secret, token, flow.state, flow.cookie]) {
      assert.ok(!logged.includes(sensitive))
    }
  }
  assert.equal(warning.mock.callCount(), failures.length)
})

test("CMS rejects an image with damaged bytes before creating the Git tree", () => {
  const damaged = Buffer.from(png, "base64")
  damaged[41] ^= 1
  assert.throws(
    () =>
      attachment(
        { path: "content/physical-ai/test.md", bytes: damaged.toString("base64") },
        fixtureRegistry(),
      ),
    (error) => error.status === 400 && error.issue.rule === "attachment-format",
  )
})

test("CMS stores the exact Markdown body and referenced image and renders them in Quartz", async (t) => {
  const file = "content/physical-ai/test.md"
  const note = {
    path: file,
    revision: SHA_B,
    title: "Edited note",
    tags: ["robotics"],
    images: [png],
  }
  const registry = fixtureRegistryBlob()
  const asset = attachment({ path: file, bytes: png }, fixtureRegistry())
  note.markdown = articleBody(asset.relative, "\r\n")
  let writes = 0
  const blobs = new Map()
  const files = new Map()
  const fake = async (path, method = "GET", data) => {
    if (method !== "GET") writes++
    if (path === root + "/git/ref/heads/codex/mvp") return { object: { sha: SHA_A } }
    if (path === root + "/git/commits/" + SHA_A) return { tree: { sha: SHA_C } }
    if (path === root + "/git/trees/" + SHA_C + "?recursive=1") {
      return {
        tree: [registry.entry, { path: file, type: "blob", mode: "100644", sha: SHA_B, size: 104 }],
        truncated: false,
      }
    }
    if (path === root + "/git/blobs/" + registry.entry.sha) return registry.blob
    if (path === root + "/git/blobs/" + SHA_B)
      return {
        encoding: "base64",
        content: Buffer.from(
          "---\ntitle: Old\nlisting: true\ncustom:\n  calibration: '002'\ncreated: 2026-01-01\n---\n\nOld body\n",
        ).toString("base64"),
      }
    if (path === root + "/git/blobs" && method === "POST") {
      const raw = Buffer.from(data.content, "base64")
      const sha = createHash("sha1").update(raw).digest("hex")
      blobs.set(sha, raw)
      return { sha }
    }
    if (path === root + "/git/trees" && method === "POST") {
      assert.equal(data.base_tree, SHA_C)
      assert.deepEqual(
        data.tree.map((entry) => entry.path),
        ["content/physical-ai/media/test/" + asset.relative.split("/").at(-1), file],
      )
      for (const entry of data.tree) files.set(entry.path, blobs.get(entry.sha))
      return { sha: "d".repeat(40) }
    }
    if (path === root + "/git/commits" && method === "POST") {
      assert.deepEqual(data.parents, [SHA_A])
      return { sha: "e".repeat(40) }
    }
    if (path === root + "/git/refs/heads/codex/mvp" && method === "PATCH") {
      assert.equal(data.force, false)
      return { object: { sha: data.sha } }
    }
    throw new Error("Unexpected request " + method + " " + path)
  }
  assert.equal((await publish(fake, note)).route, "/blog/physical-ai/test")
  assert.equal(writes, 5)
  const raw = files.get(file).toString("utf8")
  const { data, content } = readContentMarkdown(raw)
  assert.equal(content, note.markdown)
  assert.equal(data.title, note.title)
  assert.deepEqual(data.tags, note.tags)
  assert.equal(data.listing, true)
  assert.deepEqual(data.custom, { calibration: "002" })
  assert.equal(new Date(data.created).toISOString().slice(0, 10), "2026-01-01")
  await checkPublishedTree(t, files, file, Buffer.from(png, "base64"))
  await assert.rejects(publish(fake, { ...note, revision: SHA_C }), { status: 409 })
  await assert.rejects(publish(fake, { ...note, path: ".github/workflows/deploy.yaml" }), {
    status: 400,
  })
  await assert.rejects(
    publish(fake, { ...note, markdown: "## 문서\n\n[링크](ftp://example.com/source)" }),
    (error) => error.status === 400 && error.issue?.line === 3 && error.issue?.file === file,
  )
  assert.equal(writes, 5)
})

test("publication waits for Actions, the exact deployed revision and actual HTML", async () => {
  const path = "content/physical-ai/robot.md"
  const github = async () => ({
    workflow_runs: [
      {
        id: 123,
        head_sha: SHA_A,
        head_branch: "codex/mvp",
        status: "completed",
        conclusion: "success",
      },
    ],
  })
  const wrongVersion = async () => response({ revision: SHA_B })
  assert.equal(
    (await publication(github, { sha: SHA_A, path }, previewTarget, wrongVersion)).state,
    "deploying",
  )
  const live = async (url) =>
    new URL(url).pathname.endsWith(".json")
      ? response({ revision: SHA_A })
      : new Response(null, { headers: { "content-type": "text/html" } })
  assert.deepEqual(await publication(github, { sha: SHA_A, path }, previewTarget, live), {
    actions: "https://github.com/pachylab/blog/actions/runs/123",
    state: "published",
    url: origin + "/blog/physical-ai/robot",
  })
})

test("preview renders code, KaTeX, and locally attached image bytes", async () => {
  const note = { category: "physical-ai", slug: "sensor", images: [png] }
  const image = attachment({ ...note, bytes: png }, fixtureRegistry())
  const result = await preview(
    {
      ...note,
      markdown:
        "## Sensor\n\n$E=mc^2$\n\n~~~js\nconst gain = 2\n~~~\n\n![sensor](" + image.relative + ")",
    },
    previewTarget,
    fixtureRegistry(),
  )
  assert.match(result.html, /class="language-js"/)
  assert.match(result.html, /class="katex"/)
  assert.match(result.html, /data:image\/png;base64,/)
})
