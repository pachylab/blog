import assert from "node:assert/strict"
import { test } from "node:test"
import {
  productionEnvironment,
  publishProduction,
  trustedProduction,
  verifyProduction,
} from "../tools/web/vercel-ci/production.mjs"

const sha = "a".repeat(40)
const host = "pachylab-blog-preview.vercel.app"
const deployment = (id, revision = sha) => ({
  id,
  projectId: "prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE",
  url: "pachylab-blog-preview-" + id.slice(4).toLowerCase() + "-pachylab.vercel.app",
  target: "production",
  readyState: "READY",
  meta: { pachylabRevision: revision, pachylabBranch: "v4" },
})

function fixture() {
  const previous = deployment("dpl_old", "b".repeat(40))
  const candidate = deployment("dpl_new")
  let current = previous
  const events = []
  return {
    previous,
    candidate,
    events,
    get current() {
      return current
    },
    inputs: {
      sha,
      checkBranch: async () => events.push("branch"),
      lookup: async () => current,
      stage: async () => {
        events.push("stage")
        return candidate
      },
      verify: async (url) => {
        events.push(url === host ? "public" : "staged")
        return true
      },
      promote: async () => {
        events.push("promote")
        current = candidate
      },
      rollback: async () => {
        events.push("rollback")
        current = previous
      },
    },
  }
}

test("production release checks the branch twice and validates before promotion", async () => {
  const f = fixture()
  assert.equal(await publishProduction(f.inputs), f.candidate)
  assert.deepEqual(f.events, ["branch", "stage", "staged", "branch", "promote", "public"])
})

test("failed staged verification never promotes", async () => {
  const f = fixture()
  await assert.rejects(publishProduction({ ...f.inputs, verify: async () => false }))
  assert.equal(f.current, f.previous)
  assert.ok(!f.events.includes("promote"))
})

test("failed public verification rolls back only its own deployment", async () => {
  const f = fixture()
  await assert.rejects(
    publishProduction({ ...f.inputs, verify: async (url) => url !== host }),
    /previous alias restored/,
  )
  assert.equal(f.current, f.previous)
  assert.ok(f.events.includes("rollback"))
})

test("stale revision cannot promote; preview and wrong-project candidates are rejected", async () => {
  const f = fixture()
  let checks = 0
  await assert.rejects(
    publishProduction({
      ...f.inputs,
      checkBranch: async () => {
        if (++checks > 1) throw new Error("stale")
      },
    }),
    /stale/,
  )
  assert.ok(!f.events.includes("promote"))
  assert.throws(() => trustedProduction({ ...f.candidate, target: "preview" }, sha))
  assert.throws(() => trustedProduction({ ...f.candidate, projectId: "wrong" }, sha))
  assert.throws(() => trustedProduction(f.candidate, "c".repeat(40)))
})

test("only an authenticated push context for v4 qualifies", () => {
  const env = {
    GITHUB_ACTIONS: "true",
    GITHUB_EVENT_NAME: "push",
    GITHUB_REPOSITORY: "pachylab/blog",
    GITHUB_REPOSITORY_ID: "1247492506",
    GITHUB_REF: "refs/heads/v4",
    GITHUB_SHA: sha,
  }
  assert.ok(productionEnvironment(env))
  assert.ok(!productionEnvironment({ ...env, GITHUB_EVENT_NAME: "pull_request" }))
  assert.ok(!productionEnvironment({ ...env, GITHUB_REF: "refs/heads/codex/mvp" }))
})

test("smoke checks require the deployed revision and enabled unauthenticated production CMS", async () => {
  let enabled = true
  let revision = sha
  const request = async (url) => {
    if (url.includes("build-version.json")) return Response.json({ revision })
    if (url.includes("action=session"))
      return Response.json({ enabled, authorized: false, mode: "production" })
    return new Response("Pachylab Blog", { headers: { "Content-Type": "text/html" } })
  }
  const pause = async () => {}
  assert.ok(await verifyProduction(host, sha, true, request, pause))
  enabled = false
  assert.ok(!(await verifyProduction(host, sha, true, request, pause)))
  enabled = true
  revision = "b".repeat(40)
  assert.ok(!(await verifyProduction(host, sha, true, request, pause)))
})

test("production retries renew the abort signal and emit only bounded diagnostic facts", async () => {
  const signals = new Set()
  const reports = []
  let attempt = 0
  const request = async (url, options) => {
    signals.add(options.signal)
    if (url.includes("build-version.json")) {
      return Response.json({ revision: attempt === 0 ? "wrong" : sha })
    }
    if (url.includes("action=session")) {
      return Response.json({
        enabled: true,
        authorized: false,
        mode: "production",
        internal: "do-not-log",
      })
    }
    return new Response("Pachylab Blog", { headers: { "Content-Type": "text/html" } })
  }
  const pause = async () => {
    attempt++
  }
  assert.ok(await verifyProduction(host, sha, true, request, pause, (value) => reports.push(value)))
  assert.equal(signals.size, 2)
  assert.equal(reports.length, 1)
  assert.equal(reports[0].checks.revision, false)
  assert.equal(reports[0].checks.session, true)
  assert.equal(reports[0].status.marker, 200)
  assert.ok(!JSON.stringify(reports).includes("do-not-log"))
})

test("a rejected probe does not conceal the status of the other production checks", async () => {
  const reports = []
  const request = async (url) => {
    if (url.includes("build-version.json")) throw new Error("private network diagnostic")
    if (url.includes("action=session")) {
      return Response.json({ enabled: false, authorized: false, mode: "production" })
    }
    return new Response("Pachylab Blog", { headers: { "Content-Type": "text/html" } })
  }
  const pause = async () => {}
  const verified = await verifyProduction(host, sha, true, request, pause, (value) =>
    reports.push(value),
  )
  assert.equal(verified, false)
  assert.equal(reports.length, 2)
  assert.equal(reports[1].status.marker, null)
  assert.equal(reports[1].status.session, 200)
  assert.equal(reports[1].checks.session, false)
  assert.equal(reports[1].checks.home, true)
  assert.ok(!JSON.stringify(reports).includes("private network diagnostic"))
})
