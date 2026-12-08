import assert from "node:assert/strict"
import { test } from "node:test"
import {
  authorizedSession,
  oauthCallback,
  oauthStart,
  privateOAuthCookie,
  privateSessionCookie,
  readConfig,
  readPrivateConfig,
  sessionCookie,
  verifyWriter,
} from "../tools/web/auth.mjs"
import { github } from "../tools/web/content.mjs"
import { productionTarget, repository, repositoryId } from "../tools/web/targets.mjs"
import { createPrivateAuth } from "../api/private-auth.js"
import { createAdmin } from "../api/admin.js"

const origin = productionTarget.adminOrigin
const host = new URL(origin).host
const now = 1_000_000
const actor = 123
const privateId = 101
const env = {
  PACHYLAB_CMS_MODE: "production",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "v4",
  PACHYLAB_GITHUB_APP_CLIENT_ID: "fixture-public",
  PACHYLAB_GITHUB_APP_CLIENT_SECRET: "fixture-public-secret",
  PACHYLAB_CMS_SESSION_KEY: Buffer.alloc(32, 1).toString("base64url"),
  PACHYLAB_ADMIN_IDS: String(actor),
  PACHYLAB_PRIVATE_AUTH_ENABLED: "true",
  PACHYLAB_PRIVATE_APP_CLIENT_ID: "fixture-private",
  PACHYLAB_PRIVATE_APP_CLIENT_SECRET: "fixture-private-secret",
  PACHYLAB_PRIVATE_SESSION_KEY: Buffer.alloc(32, 2).toString("base64url"),
  PACHYLAB_PRIVATE_REPOSITORY: "pachylab/fixture-private",
  PACHYLAB_PRIVATE_REPOSITORY_ID: String(privateId),
}
const publicToken = "ghu_" + "fixture_public"
const privateToken = "ghu_" + "fixture_private"
const pair = (value) => value.split(";")[0]
const req = (cookies = "", overrides = {}) => ({
  method: "GET",
  url: "/api/private-auth",
  headers: { host, cookie: cookies },
  ...overrides,
})

function fixture() {
  const calls = []
  const settings = {
    privateActor: actor,
    visibility: "private",
    permissions: { contents: "write", metadata: "read" },
    total: 1,
  }

  async function request(value, options) {
    const url = new URL(value)
    const path = url.pathname + url.search
    calls.push({ path, method: options.method })
    if (path === "/login/oauth/access_token") {
      const privateFlow = options.body.get("client_id") === env.PACHYLAB_PRIVATE_APP_CLIENT_ID
      const id = privateFlow ? privateId : repositoryId
      assert.equal(options.body.get("repository_id"), String(id))
      const callback = privateFlow ? "/api/private-auth" : "/api/admin"
      assert.equal(options.body.get("redirect_uri"), origin + callback)
      assert.ok(options.body.get("code_verifier"))
      return Response.json({
        access_token: privateFlow ? privateToken : publicToken,
        expires_in: privateFlow ? 7200 : 600,
      })
    }
    if (options.method === "DELETE") return new Response(null, { status: 204 })
    const token = options.headers.Authorization
    const privateFlow = token === "Bearer " + privateToken
    assert.equal(token, "Bearer " + (privateFlow ? privateToken : publicToken))
    const id = privateFlow ? privateId : repositoryId
    if (path === "/user") {
      return Response.json({ id: privateFlow ? settings.privateActor : actor, login: "fixture" })
    }
    if (path === "/repositories/" + id) {
      return Response.json({
        id,
        full_name: privateFlow ? env.PACHYLAB_PRIVATE_REPOSITORY : repository,
        owner: { id: 42 },
        private: privateFlow,
        visibility: privateFlow ? settings.visibility : "public",
        archived: false,
        default_branch: privateFlow ? "main" : "v4",
        permissions: { pull: true, push: true },
      })
    }
    if (path === "/user/installations?per_page=100") {
      return Response.json({
        installations: [
          {
            id: 77,
            account: { id: 42 },
            repository_selection: "selected",
            permissions: privateFlow
              ? settings.permissions
              : { contents: "write", actions: "read", pull_requests: "write" },
          },
        ],
      })
    }
    if (path === "/user/installations/77/repositories?per_page=2") {
      const total = privateFlow ? settings.total : 1
      return Response.json({
        total_count: total,
        repositories: total === 1 ? [{ id }] : [{ id }, { id: 999 }],
      })
    }
    throw new Error("Unexpected fixture route: " + path)
  }

  async function login(config, cookies = "", time = now) {
    const flow = oauthStart(config, time)
    const state = new URL(flow.redirect).searchParams.get("state")
    const url = new URL(origin + (config.privateTarget ? "/api/private-auth" : "/api/admin"))
    url.searchParams.set("state", state)
    url.searchParams.set("code", "fixture-code")
    const requestCookies = [cookies, pair(flow.cookie)].filter(Boolean).join("; ")
    return oauthCallback(req(requestCookies), url, config, time, request)
  }

  async function parent() {
    return pair(await login(readConfig(env, host)))
  }

  return { calls, settings, request, login, parent }
}

function response() {
  const headers = {}
  return {
    headers,
    setHeader(key, value) {
      headers[key] = value
    },
    writeHead(status, values) {
      this.status = status
      Object.assign(headers, values)
    },
    end(body = "") {
      this.body = body
    },
  }
}

test("private OAuth requires a canonical production parent and separate keys", async () => {
  const f = fixture()
  assert.equal(readPrivateConfig(env, req(), now), null)
  const parent = await f.parent()
  const request = req(parent)
  assert.ok(readPrivateConfig(env, request, now))
  assert.equal(readPrivateConfig({ ...env, PACHYLAB_PRIVATE_AUTH_ENABLED: "" }, request, now), null)
  assert.equal(readPrivateConfig({ ...env, VERCEL_ENV: "preview" }, request, now), null)
  const wrongHost = req(parent, { headers: { host: "fixture.invalid", cookie: parent } })
  assert.equal(readPrivateConfig(env, wrongHost, now), null)
  const reused = { ...env, PACHYLAB_PRIVATE_SESSION_KEY: env.PACHYLAB_CMS_SESSION_KEY }
  assert.equal(readPrivateConfig(reused, request, now), null)
})

test("private cookies are bound to one parent and expire with it", async () => {
  const f = fixture()
  const parent = await f.parent()
  const config = readPrivateConfig(env, req(parent), now)
  const flow = oauthStart(config, now)
  assert.ok(flow.cookie.startsWith(privateOAuthCookie + "="))
  const loggedIn = await f.login(config, parent)
  assert.ok(loggedIn.startsWith(privateSessionCookie + "="))
  assert.ok(loggedIn.includes("Max-Age=600"))
  const cookies = parent + "; " + pair(loggedIn)
  const session = authorizedSession(req(cookies), config, now)
  assert.equal(session.id, actor)
  const publicConfig = readConfig(env, host)
  assert.equal(authorizedSession(req(pair(loggedIn)), publicConfig, now), null)
  assert.equal(authorizedSession(req(parent), config, now), null)
  assert.equal(authorizedSession(req(cookies), config, now + 600_000), null)
  const replacement = await f.parent()
  const other = replacement + "; " + pair(loggedIn)
  const otherConfig = readPrivateConfig(env, req(other), now)
  assert.equal(authorizedSession(req(other), otherConfig, now), null)
})

test("private OAuth rejects a different account or excessive repository scope", async () => {
  const f = fixture()
  const parent = await f.parent()
  const config = readPrivateConfig(env, req(parent), now)
  f.settings.privateActor += 1
  await assert.rejects(f.login(config, parent), { reason: "account" })
  f.settings.privateActor = actor
  f.settings.total = 2
  await assert.rejects(f.login(config, parent), { reason: "installation" })
  f.settings.total = 1
  f.settings.permissions.actions = "read"
  await assert.rejects(f.login(config, parent), { reason: "installation" })
})

test("private session authorization rechecks current repository visibility", async () => {
  const f = fixture()
  const parent = await f.parent()
  const config = readPrivateConfig(env, req(parent), now)
  const cookie = pair(await f.login(config, parent))
  const session = authorizedSession(req(parent + "; " + cookie), config, now)
  const api = github(session.token, f.request)
  await verifyWriter(api, session, config)
  f.settings.visibility = "public"
  await assert.rejects(verifyWriter(api, session, config), { reason: "repository" })
})

test("private auth endpoint is disabled without parent and rejects cross-origin logout", async () => {
  const f = fixture()
  const handler = createPrivateAuth({ env, request: f.request, now: () => now })
  const denied = response()
  await handler(req("", { url: "/api/private-auth?action=login" }), denied)
  assert.equal(denied.status, 401)
  assert.equal(f.calls.length, 0)
  const parent = await f.parent()
  const result = response()
  await handler(
    req(parent, {
      method: "POST",
      url: "/api/private-auth?action=logout",
      headers: { host, cookie: parent, origin: "https://fixture.invalid" },
    }),
    result,
  )
  assert.equal(result.status, 403)
  assert.equal(result.headers["Cache-Control"], "no-store")
  const config = readPrivateConfig(env, req(parent), now)
  const cookies = parent + "; " + pair(await f.login(config, parent))
  const loggedOut = response()
  await handler(
    req(cookies, {
      method: "POST",
      url: "/api/private-auth?action=logout",
      headers: { host, cookie: cookies, origin },
    }),
    loggedOut,
  )
  assert.equal(loggedOut.status, 200)
  const cleared = loggedOut.headers["Set-Cookie"]
  assert.ok(cleared.every((value) => value.includes("Max-Age=0")))
  assert.ok(cleared.some((value) => value.startsWith(privateSessionCookie + "=")))
  assert.ok(!cleared.some((value) => value.startsWith(sessionCookie + "=")))
})

test("admin rejects private operations without the separate session and never falls back", async () => {
  const f = fixture()
  const handler = createAdmin({ env, request: f.request, now: () => now })
  const parent = await f.parent()
  f.calls.length = 0
  for (const action of ["private-list", "private-note"]) {
    const res = response()
    await handler(req(parent, { url: "/api/admin?action=" + action }), res)
    assert.equal(res.status, 403)
    assert.equal(res.headers["Cache-Control"], "no-store")
  }
  for (const action of ["private-save", "private-delete", "private-unpublish"]) {
    const res = response()
    await handler(
      req(parent, {
        method: "POST",
        url: "/api/admin?action=" + action,
        headers: { host, cookie: parent, origin, "content-type": "application/json" },
        body: {},
      }),
      res,
    )
    assert.equal(res.status, action === "private-unpublish" ? 409 : 403)
  }
  assert.equal(f.calls.length, 0)
})

test("admin logout clears both session families and requests both token revocations", async () => {
  const f = fixture()
  const parent = await f.parent()
  const config = readPrivateConfig(env, req(parent), now)
  const cookies = parent + "; " + pair(await f.login(config, parent))
  const handler = createAdmin({ env, request: f.request, now: () => now })
  f.calls.length = 0
  const res = response()
  await handler(
    req(cookies, {
      method: "POST",
      url: "/api/admin?action=logout",
      headers: { host, cookie: cookies, origin },
    }),
    res,
  )
  assert.equal(res.status, 200)
  const cleared = res.headers["Set-Cookie"]
  assert.equal(cleared.length, 4)
  assert.ok(cleared.every((value) => value.includes("Max-Age=0")))
  assert.ok(cleared.some((value) => value.startsWith(sessionCookie + "=")))
  assert.ok(cleared.some((value) => value.startsWith(privateSessionCookie + "=")))
  assert.deepEqual(f.calls, [
    { path: "/applications/fixture-private/token", method: "DELETE" },
    { path: "/applications/fixture-public/token", method: "DELETE" },
  ])
})

test("admin rejects private requests after repository visibility changes", async () => {
  const f = fixture()
  const parent = await f.parent()
  const config = readPrivateConfig(env, req(parent), now)
  const cookies = parent + "; " + pair(await f.login(config, parent))
  const handler = createAdmin({ env, request: f.request, now: () => now })
  f.settings.visibility = "public"
  f.calls.length = 0
  const res = response()
  await handler(req(cookies, { url: "/api/admin?action=private-list" }), res)
  assert.equal(res.status, 403)
  assert.ok(!f.calls.some(({ path }) => path.includes("/git/")))
  const status = response()
  await handler(req(cookies, { url: "/api/admin?action=session" }), status)
  assert.equal(JSON.parse(status.body).authorized, true)
})

test("authenticated administrator can distinguish disabled and invalid private configuration", async () => {
  const f = fixture()
  const parent = await f.parent()
  f.calls.length = 0
  const disabled = createPrivateAuth({
    env: { ...env, PACHYLAB_PRIVATE_AUTH_ENABLED: "false" },
    request: f.request,
    now: () => now,
  })
  const status = response()
  await disabled(req(parent, { url: "/api/private-auth?action=session" }), status)
  assert.equal(status.status, 200)
  assert.deepEqual(JSON.parse(status.body), { enabled: false, authorized: false })
  assert.equal(status.headers["Cache-Control"], "no-store")
  const login = response()
  await disabled(req(parent, { url: "/api/private-auth?action=login" }), login)
  assert.equal(login.status, 403)
  const invalid = createPrivateAuth({
    env: { ...env, PACHYLAB_PRIVATE_REPOSITORY_ID: "" },
    request: f.request,
    now: () => now,
  })
  const broken = response()
  await invalid(req(parent, { url: "/api/private-auth?action=session" }), broken)
  assert.equal(broken.status, 503)
  assert.equal(f.calls.length, 0)
})
