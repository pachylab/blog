import { fixtureRegistry, fixtureRegistryBlob } from "./helpers/content-registry.mjs"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { attachment, CmsError, publish } from "../tools/web/content.mjs"
import { readConfig, oauthStart, oauthCallback, authorizedSession } from "../tools/web/auth.mjs"
import { publication, verifyUnpublished } from "../tools/web/publication.mjs"
import {
  deploymentTarget,
  gitRoot,
  previewTarget,
  productionTarget,
  repositoryId,
} from "../tools/web/targets.mjs"

const head = "a".repeat(40)
const tree = "b".repeat(40)
const proposed = "c".repeat(40)
const merged = "d".repeat(40)
const newer = "e".repeat(40)
const reviewRef = "codex/publish/" + "f".repeat(64)
const file = "content/physical-ai/review-note.md"
const page = productionTarget.blogOrigin + "/blog/physical-ai/review-note"
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgCrn3HwAD5AI8m8jpWgAAAABJRU5ErkJggg=="
const env = {
  PACHYLAB_GITHUB_APP_CLIENT_ID: "mock-id",
  PACHYLAB_GITHUB_APP_CLIENT_SECRET: "mock-secret",
  PACHYLAB_CMS_SESSION_KEY: Buffer.alloc(32, 29).toString("base64url"),
}
const productionEnv = {
  PACHYLAB_CMS_MODE: "production",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_REF: "v4",
}
const ref = (target = productionTarget) => gitRoot + "/git/ref/heads/" + target.branch
const response = (value) => Response.json(value)

function pull(branch = reviewRef, sha = proposed, fields = {}) {
  return {
    number: 9,
    state: "open",
    base: { ref: "v4", repo: { id: repositoryId } },
    head: { ref: branch, sha, repo: { id: repositoryId } },
    ...fields,
  }
}

test("hosting environment fixes the repository branch and callback origin", () => {
  assert.equal(deploymentTarget({}), previewTarget)
  assert.equal(deploymentTarget(productionEnv), productionTarget)
  assert.equal(productionTarget.blogOrigin, "https://blog.pachylab.com")
  assert.equal(productionTarget.adminOrigin, "https://blog.pachylab.com")
  assert.equal(productionTarget.legacyAdminOrigin, "https://pachylab-blog-preview.vercel.app")
  const legacy = readConfig({ ...env, ...productionEnv }, "pachylab-blog-preview.vercel.app")
  assert.equal(legacy.origin, productionTarget.legacyAdminOrigin)
  const official = readConfig({ ...env, ...productionEnv }, "blog.pachylab.com")
  assert.equal(official.origin, productionTarget.adminOrigin)
  assert.equal(
    new URL(oauthStart(official, 0).redirect).searchParams.get("redirect_uri"),
    productionTarget.adminOrigin + "/api/admin",
  )
  for (const mismatch of [
    { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "codex/vercel-public-release" },
    { ...productionEnv, VERCEL_ENV: "preview" },
    { ...productionEnv, VERCEL_GIT_COMMIT_REF: "codex/mvp" },
    { ...productionEnv, PACHYLAB_CMS_MODE: "preview" },
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "v4" },
  ])
    assert.equal(readConfig({ ...env, ...mismatch }), null)
  assert.equal(readConfig({ ...env, ...productionEnv }).origin, productionTarget.adminOrigin)
  assert.equal(
    readConfig({
      ...env,
      ...productionEnv,
      PACHYLAB_WEB_ORIGIN: previewTarget.adminOrigin,
    }),
    null,
  )
})

test("production OAuth requires Pull requests write and rejects a preview session using the same key", async () => {
  const production = readConfig({ ...env, ...productionEnv })
  const preview = readConfig(env)
  const user = { id: 262262308, login: "mock-admin" }
  const now = 1_790_000_000_000
  function github(pullRequests) {
    return async (url) => {
      const path = new URL(url).pathname
      if (path === "/login/oauth/access_token")
        return response({ access_token: "ghu_fixture", expires_in: 3600 })
      if (path === "/user") return response(user)
      if (path === "/repositories/" + repositoryId)
        return response({
          id: repositoryId,
          full_name: "pachylab/blog",
          owner: user,
          permissions: { push: true },
        })
      if (path === "/user/installations")
        return response({
          installations: [
            {
              id: 7,
              account: user,
              repository_selection: "selected",
              permissions: { contents: "write", actions: "read", pull_requests: pullRequests },
            },
          ],
        })
      if (path === "/user/installations/7/repositories")
        return response({ total_count: 1, repositories: [{ id: repositoryId }] })
      assert.fail(path)
    }
  }
  function authenticate(config, request) {
    const start = oauthStart(config, now)
    const state = new URL(start.redirect).searchParams.get("state")
    const url = new URL("/api/admin?code=mock&state=" + state, config.origin)
    return oauthCallback(
      { headers: { cookie: start.cookie.split(";")[0] } },
      url,
      config,
      now,
      request,
    )
  }
  await assert.rejects(authenticate(production, github("read")), { status: 403 })
  const session = await authenticate(preview, github(undefined))
  const req = { headers: { cookie: session.split(";")[0] } }
  assert.equal(authorizedSession(req, preview, now).id, user.id)
  assert.equal(authorizedSession(req, production, now), null)
  const productionSession = await authenticate(production, github("write"))
  assert.match(productionSession, /HttpOnly; Secure; SameSite=Lax/)
  const legacy = readConfig({ ...env, ...productionEnv }, "pachylab-blog-preview.vercel.app")
  assert.equal(
    authorizedSession({ headers: { cookie: productionSession.split(";")[0] } }, legacy, now),
    null,
  )
})

test("production requires branch protection before opening a public review", async () => {
  const changes = {
    title: "Review",
    category: "physical-ai",
    slug: "review-note",
    tags: [],
    markdown: "Draft",
  }
  await assert.rejects(
    publish(
      async (path, method = "GET") => {
        assert.equal(path, gitRoot + "/branches/v4")
        assert.equal(method, "GET")
        return { protected: false }
      },
      changes,
      0,
      productionTarget,
    ),
    { status: 403 },
  )
})

test("production records one content commit and retries a PR request without moving v4", async () => {
  const note = {
    title: "Review",
    category: "physical-ai",
    slug: "review-note",
    tags: ["physical-ai/control"],
    markdown: "",
    images: [png],
    branch: "main",
    repository: "example/other",
  }
  const image = attachment({ ...note, bytes: png }, fixtureRegistry())
  note.markdown = "## Review\n\n![attachment](" + image.relative + ")"
  const registry = fixtureRegistryBlob()
  let savedRef
  let savedPull
  let failures = 1
  let commitCount = 0
  let createRefs = 0
  async function api(path, method = "GET", data) {
    if (path === gitRoot)
      return { id: repositoryId, full_name: "pachylab/blog", allow_auto_merge: false }
    assert.ok(path.startsWith(gitRoot + "/"))
    assert.notEqual(method, "PATCH")
    if (path === gitRoot + "/branches/v4") return { protected: true }
    if (path === ref()) return { object: { sha: head } }
    if (path === gitRoot + "/git/commits/" + head) return { tree: { sha: tree } }
    if (path === gitRoot + "/git/commits/" + proposed)
      return { tree: { sha: merged }, parents: [{ sha: head }] }
    if (path.startsWith(gitRoot + "/git/trees/" + tree)) return { tree: [registry.entry] }
    if (path === gitRoot + "/git/blobs/" + registry.entry.sha) return registry.blob
    if (path === gitRoot + "/git/blobs")
      return { sha: createHash("sha1").update(data.content).digest("hex") }
    if (path === gitRoot + "/git/trees") {
      assert.deepEqual(
        data.tree.map((entry) => entry.path),
        [image.relative.replace("./", "content/physical-ai/"), file],
      )
      return { sha: merged }
    }
    if (path.startsWith(gitRoot + "/pulls?")) {
      const query = new URL(path, "https://api.github.com").searchParams
      assert.equal(query.get("base"), "v4")
      return savedPull ? [savedPull] : []
    }
    if (path.startsWith(gitRoot + "/git/ref/heads/codex/publish/")) {
      if (!savedRef) throw new CmsError(404, "Ref missing")
      assert.equal(path, gitRoot + "/git/ref/heads/" + savedRef)
      return { object: { sha: proposed } }
    }
    if (path === gitRoot + "/git/commits" && method === "POST") {
      assert.deepEqual(data.parents, [head])
      commitCount++
      return { sha: proposed }
    }
    if (path === gitRoot + "/git/refs" && method === "POST") {
      assert.match(data.ref, /^refs\/heads\/codex\/publish\/auto\/[a-f0-9]{64}$/)
      savedRef = data.ref.slice("refs/heads/".length)
      createRefs++
      return {}
    }
    if (path === gitRoot + "/pulls" && method === "POST") {
      assert.equal(data.base, "v4")
      assert.equal(data.head, savedRef)
      if (failures-- > 0) throw new CmsError(502, "Temporary failure")
      savedPull = pull(savedRef)
      return savedPull
    }
    assert.fail(method + " " + path)
  }
  const now = Date.parse("2026-12-01T00:00:00Z")
  await assert.rejects(publish(api, note, now, productionTarget), { status: 502 })
  const receipt = await publish(api, note, now, productionTarget)
  assert.equal(receipt.review, 9)
  assert.equal(receipt.autoMerge, "disabled")
  assert.equal(receipt.reviewRef, savedRef)
  assert.equal(receipt.path, file)
  assert.deepEqual(await publish(api, note, now, productionTarget), receipt)
  assert.equal(commitCount, 1)
  assert.equal(createRefs, 1)
})

test("Production status uses the merged SHA and requires the actual article to be served", async () => {
  const input = { sha: proposed, path: file, review: "9", reviewRef }
  let record = pull()
  let finish = "success"
  let build = "success"
  let deploy = "success"
  let served = proposed
  let found = true
  async function api(path) {
    if (path === gitRoot + "/pulls/9") return record
    if (path.startsWith(gitRoot + "/actions/workflows/deploy.yaml/runs?")) {
      const query = new URL(path, "https://api.github.com").searchParams
      assert.equal(query.get("head_sha"), merged)
      assert.equal(query.get("event"), "push")
      assert.equal(query.get("branch"), "v4")
      return {
        workflow_runs: [
          { id: 21, head_sha: merged, head_branch: "v4", status: "completed", conclusion: finish },
        ],
      }
    }
    if (path.startsWith(gitRoot + "/actions/runs/21/jobs?"))
      return {
        jobs: [
          { id: 1, name: "release-check", status: "completed", conclusion: build },
          ...(deploy
            ? [{ id: 2, name: "deploy-production", status: "completed", conclusion: deploy }]
            : []),
        ],
      }
    if (path === ref()) return { object: { sha: merged } }
    assert.fail(path)
  }
  async function get(url, options) {
    if (new URL(url).pathname.endsWith(".json")) return response({ revision: served })
    assert.equal(new URL(url).origin + new URL(url).pathname, page)
    assert.equal(options.method, "HEAD")
    return new Response(null, {
      status: found ? 200 : 404,
      headers: { "Content-Type": "text/html" },
    })
  }
  assert.equal((await publication(api, input, productionTarget, get)).state, "review")
  record = pull(reviewRef, newer, { state: "closed", merged: true, merge_commit_sha: merged })
  const pendingDeployment = await publication(api, input, productionTarget, get)
  assert.equal(pendingDeployment.state, "deploying")
  assert.equal(pendingDeployment.reviewHeadSha, newer)
  served = merged
  assert.equal((await publication(api, input, productionTarget, get)).url, page)
  found = false
  assert.equal((await publication(api, input, productionTarget, get)).state, "deploymentFailed")
  finish = "failure"
  found = true
  assert.equal((await publication(api, input, productionTarget, get)).state, "published")
  deploy = null
  assert.equal((await publication(api, input, productionTarget, get)).state, "unconfirmed")
  deploy = "failure"
  assert.equal((await publication(api, input, productionTarget, get)).state, "deploymentFailed")
  build = "failure"
  assert.equal((await publication(api, input, productionTarget, get)).state, "buildFailed")
  record = pull(reviewRef, proposed, { base: { ref: "v4", repo: { id: 1 } } })
  await assert.rejects(publication(api, input, productionTarget, get), { status: 404 })
})

test("CMS rejects incomplete image files and unsafe tag path components before any Git request", async () => {
  assert.throws(
    () =>
      attachment(
        {
          category: "physical-ai",
          slug: "review-note",
          bytes: Buffer.from(png, "base64").subarray(0, 23).toString("base64"),
        },
        fixtureRegistry(),
      ),
    { status: 400, message: /^콘텐츠 검증에 실패했습니다/ },
  )
  await assert.rejects(
    publish(() => assert.fail("No Git request expected"), {
      category: "physical-ai",
      slug: "review-note",
      title: "Review",
      markdown: "Draft",
      tags: ["robotics/../draft"],
    }),
    { status: 400, message: /^콘텐츠 검증에 실패했습니다/ },
  )
})

test("withdrawal requires the same deployed SHA and missing routes on all public hosts", async () => {
  let blockedHost = ""
  let served = head
  const routes = ["/blog/physical-ai/review-note", "/blog/previous-note"]
  const visited = new Set()
  const request = async (value, options) => {
    const url = new URL(value)
    visited.add(url.hostname)
    if (url.pathname.endsWith("build-version.json")) return Response.json({ revision: served })
    assert.ok(routes.includes(url.pathname))
    assert.equal(options.method, "HEAD")
    return new Response(null, { status: url.hostname === blockedHost ? 200 : 404 })
  }
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), true)
  assert.equal(visited.size, 3)
  blockedHost = "pachylab.github.io"
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), false)
  blockedHost = ""
  served = newer
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), false)
})

test("withdrawal follows only bounded same-document redirects to missing routes", async () => {
  const route = "/blog/physical-ai/review-note"
  const routes = [route, route + ".html", route + "/"]
  let redirect = route
  let finalStatus = 404
  let calls = 0
  const request = async (value, options) => {
    const url = new URL(value)
    assert.equal(url.searchParams.get("revision"), head)
    if (url.pathname.endsWith("build-version.json")) return response({ revision: head })
    assert.equal(options.method, "HEAD")
    assert.equal(options.redirect, "manual")
    calls++
    if (url.pathname !== route)
      return new Response(null, { status: 308, headers: { Location: redirect } })
    return new Response(null, { status: finalStatus })
  }
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), true)
  finalStatus = 200
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), false)
  finalStatus = 410
  assert.equal(await verifyUnpublished(productionTarget, head, routes, request), true)
  for (const destination of [
    "https://untrusted.example" + route,
    "/blog/other",
    "/api/admin",
    route + ".html",
  ]) {
    redirect = destination
    calls = 0
    assert.equal(await verifyUnpublished(productionTarget, head, routes, request), false)
    assert.ok(calls <= 30)
  }
})

test("withdrawal rechecks the release marker after probing the routes", async () => {
  const markers = new Map()
  const request = async (value) => {
    const url = new URL(value)
    if (url.pathname.endsWith("build-version.json")) {
      const count = (markers.get(url.origin) ?? 0) + 1
      markers.set(url.origin, count)
      return response({ revision: count === 1 ? head : newer })
    }
    return new Response(null, { status: 404 })
  }
  assert.equal(
    await verifyUnpublished(productionTarget, head, ["/blog/physical-ai/review-note"], request),
    false,
  )
})

test("withdrawal status verifies a later descendant release and rejects restored or stale routes", async () => {
  const route = "/blog/physical-ai/review-note"
  const input = { sha: proposed, path: file, review: "9", reviewRef, intent: "withdraw" }
  let live = newer
  let served = newer
  let ancestor = true
  let restored = false
  let indexed = false
  let drift = false
  let reads = 0
  async function api(path) {
    if (path === gitRoot + "/pulls/9")
      return pull(reviewRef, proposed, { state: "closed", merged: true, merge_commit_sha: merged })
    if (path.startsWith(gitRoot + "/actions/workflows/deploy.yaml/runs?"))
      return {
        workflow_runs: [
          {
            id: 21,
            head_sha: merged,
            head_branch: "v4",
            status: "completed",
            conclusion: "success",
          },
        ],
      }
    if (path.startsWith(gitRoot + "/actions/runs/21/jobs?"))
      return {
        jobs: ["release-check", "deploy-production", "deploy-pages"].map((name, id) => ({
          id,
          name,
          status: "completed",
          conclusion: "success",
        })),
      }
    if (path === ref()) {
      reads++
      return { object: { sha: drift && reads > 1 ? head : live } }
    }
    if (path === gitRoot + "/compare/" + merged + "..." + live + "?per_page=1")
      return {
        status: ancestor ? "ahead" : "diverged",
        merge_base_commit: { sha: ancestor ? merged : head },
      }
    assert.fail(path)
  }
  async function request(value) {
    const url = new URL(value)
    if (url.pathname.endsWith("build-version.json")) return response({ revision: served })
    if (url.pathname.endsWith("contentIndex.json"))
      return response(indexed ? { "physical-ai/review-note": { links: [] } } : { home: {} })
    if (url.pathname.endsWith("sitemap.xml")) return new Response("<urlset></urlset>")
    if (url.pathname.endsWith("index.xml")) return new Response("<rss></rss>")
    assert.equal(url.pathname, route)
    return new Response(null, { status: restored ? 200 : 404 })
  }
  const status = () => publication(api, input, productionTarget, request, async () => [route])
  const result = await status()
  assert.equal(result.state, "unpublished")
  assert.equal(result.deployedSha, newer)
  ancestor = false
  assert.equal((await status()).state, "superseded")
  ancestor = true
  served = merged
  assert.equal((await status()).state, "superseded")
  served = newer
  restored = true
  assert.equal((await status()).state, "superseded")
  restored = false
  indexed = true
  assert.equal((await status()).state, "superseded")
  indexed = false
  reads = 0
  drift = true
  assert.notEqual((await status()).state, "unpublished")
  drift = false
  live = merged
  served = merged
  assert.equal((await status()).state, "unpublished")
})
