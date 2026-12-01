import assert from "node:assert/strict"
import { test } from "node:test"
import { readFile } from "node:fs/promises"
import { load } from "js-yaml"
import { publication } from "../tools/web/publication.mjs"
import { previewTarget, gitRoot } from "../tools/web/targets.mjs"
import {
  checkSite,
  cliAccountUnavailable,
  describeCliFailure,
  publishPreview,
} from "../tools/web/vercel-ci/deploy.mjs"

const sha = "a".repeat(40)
const previousSha = "b".repeat(40)
const host = new URL(previewTarget.blogOrigin).hostname
const current = {
  id: "dpl_original",
  project: { id: "prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE" },
  readyState: "READY",
  target: null,
  url: "pachylab-blog-preview-original-pachylab.vercel.app",
}
const candidate = {
  ...current,
  id: "dpl_candidate",
  url: "pachylab-blog-preview-candidate-pachylab.vercel.app",
  meta: { pachylabRevision: sha, pachylabBranch: previewTarget.branch },
}

function fixture(overrides = {}) {
  let pointed = current
  const changes = []
  const sites = []
  const args = {
    sha,
    checkBranch: async (revision) => assert.equal(revision, sha),
    lookup: async (alias) => {
      assert.equal(alias, host)
      return pointed
    },
    stage: async () => candidate,
    checkSite: async (domain) => {
      sites.push(domain)
      return true
    },
    assign: async (deployment) => {
      changes.push(deployment.id)
      pointed = deployment
    },
    ...overrides,
  }
  return { args, changes, sites }
}

test("checked preview deploy verifies the unique URL before changing the existing alias", async () => {
  const { args, changes, sites } = fixture()
  assert.equal((await publishPreview(args)).id, candidate.id)
  assert.deepEqual(changes, [candidate.id])
  assert.deepEqual(sites, [candidate.url, host])
})

test("unknown projects, Production, or mismatched commits never change the alias", async () => {
  for (const change of [
    { projectId: "prj_other" },
    { target: "production" },
    { meta: { ...candidate.meta, pachylabRevision: previousSha } },
  ]) {
    const { args, changes } = fixture({ stage: async () => ({ ...candidate, ...change }) })
    await assert.rejects(publishPreview(args))
    assert.deepEqual(changes, [])
  }
  let checked = 0
  const stale = fixture({
    checkBranch: async () => {
      if (++checked > 1) throw new Error("Branch moved")
    },
  })
  await assert.rejects(publishPreview(stale.args), /Branch moved/)
  assert.deepEqual(stale.changes, [])
})

test("an alias that fails verification returns to its previous deployment", async () => {
  const { args, changes } = fixture({ checkSite: async (domain) => domain !== host })
  await assert.rejects(publishPreview(args), /existing Preview address/)
  assert.deepEqual(changes, [candidate.id, current.id])
})

test("the CMS distinguishes missing credentials, a verified manual deploy and an Actions retry", async () => {
  let jobs = [
    { id: 1, name: "verify", status: "completed", conclusion: "success" },
    {
      id: 2,
      name: "deploy-preview",
      status: "completed",
      conclusion: "failure",
      steps: [{ name: "Require Vercel preview token", conclusion: "failure" }],
    },
    { id: 3, name: "remote-browser", status: "completed", conclusion: "success" },
  ]
  let currentSha = sha
  let served = previousSha
  async function api(path) {
    if (path.startsWith(gitRoot + "/actions/workflows/"))
      return {
        workflow_runs: [
          {
            id: 12,
            head_branch: previewTarget.branch,
            head_sha: sha,
            status: "completed",
            conclusion: "failure",
            run_attempt: 2,
          },
        ],
      }
    if (path === gitRoot + "/actions/runs/12/jobs?filter=all&per_page=100") return { jobs }
    if (path === gitRoot + "/git/ref/heads/codex/mvp") return { object: { sha: currentSha } }
    assert.fail(path)
  }
  const request = async (url) =>
    new URL(url).pathname.endsWith(".json")
      ? Response.json({ revision: served })
      : new Response(null, { headers: { "content-type": "text/html" } })
  const input = { sha, path: "content/physical-ai/test.md" }
  const read = async () => (await publication(api, input, previewTarget, request)).state
  assert.equal(await read(), "credentialsRequired")
  served = sha
  assert.equal(await read(), "manualPublished")
  jobs = [...jobs, { id: 4, name: "deploy-preview", status: "in_progress" }]
  assert.equal(await read(), "deploying")
  jobs = [...jobs, { id: 5, name: "deploy-preview", status: "completed", conclusion: "success" }]
  assert.equal(await read(), "published")
  jobs = [
    ...jobs,
    {
      id: 6,
      name: "remote-browser",
      status: "completed",
      conclusion: "failure",
      steps: [{ name: "Verify hosted Preview in Chromium", conclusion: "failure" }],
    },
  ]
  assert.equal(await read(), "verificationFailed")
  currentSha = previousSha
  assert.equal(await read(), "superseded")
})

test("Preview failure reports identify the failed step of the saved commit, including older checks", async () => {
  const workflow = load(
    await readFile(new URL("../.github/workflows/mvp-verify.yml", import.meta.url), "utf8"),
  )
  const verification = workflow.jobs.verify.steps
  assert.equal(
    verification.find((step) => step.name === "Validate content registry and documents")?.run,
    "npm run check:markdown",
  )
  assert.ok(!verification.some((step) => step.name === "Check content Markdown formatting"))
  const success = { status: "completed", conclusion: "success" }
  for (const [job, step, state, failureStage] of [
    ["verify", "Install project dependencies", "workflowFailed", "dependencies"],
    ["verify", "Validate content registry and documents", "workflowFailed", "contentValidation"],
    ["verify", "Check TypeScript", "workflowFailed", "types"],
    ["verify", "Check content Markdown formatting", "workflowFailed", "markdownFormat"],
    ["verify", "Check repository formatting", "workflowFailed", "repositoryFormat"],
    ["verify", "Run automated tests", "workflowFailed", "tests"],
    ["verify", "Build Pages candidate", "workflowFailed", "pagesBuild"],
    ["verify", "Build Quartz preview", "workflowFailed", "previewBuild"],
    ["verify", "Run npm run check", "workflowFailed", "typesOrFormat"],
    ["verify", "Checkout", "workflowFailed", "unknown"],
    ["deploy-preview", "Install Vercel deployment dependencies", "workflowFailed", "dependencies"],
    ["deploy-preview", "Deploy verified revision to Vercel Preview", "deploymentFailed", "vercel"],
    ["remote-browser", "Install Chromium", "workflowFailed", "dependencies"],
    ["remote-browser", "Verify hosted Preview in Chromium", "verificationFailed", "browser"],
  ]) {
    if (!["markdownFormat", "typesOrFormat", "unknown"].includes(failureStage)) {
      assert.ok(
        workflow.jobs[job].steps.some((action) => action.name === step),
        "Missing Preview workflow step: " + step,
      )
    }
    const jobs = ["verify", "deploy-preview", "remote-browser"].map((name, id) =>
      name === job
        ? {
            id,
            name,
            status: "completed",
            conclusion: "failure",
            steps: [
              { name: "Earlier successful step", conclusion: "success" },
              { name: step, conclusion: "failure" },
            ],
          }
        : { id, name, ...success },
    )
    const request = async (url) => {
      if (url.includes("/actions/workflows/"))
        return {
          workflow_runs: [
            {
              id: 17,
              head_branch: previewTarget.branch,
              head_sha: sha,
              status: "completed",
              conclusion: "failure",
            },
          ],
        }
      if (url.includes("/actions/runs/17/jobs")) return { jobs }
      if (url.endsWith("/git/ref/heads/codex/mvp")) return { object: { sha } }
      assert.fail(url)
    }
    const info = await publication(
      request,
      { sha, path: "content/physical-ai/test.md" },
      previewTarget,
      async () => Response.json({ revision: previousSha }),
    )
    assert.deepEqual(
      info,
      { state, failureStage, actions: "https://github.com/pachylab/blog/actions/runs/17" },
      job + " / " + step,
    )
  }
})

test("the staged URL can be checked when the CMS session only accepts the stable hostname", async () => {
  const requests = []
  async function request(url) {
    const location = new URL(url)
    requests.push(location.pathname + location.search)
    if (location.pathname.endsWith(".json")) return Response.json({ revision: sha })
    if (location.pathname === "/blog/") {
      return new Response(null, { headers: { "X-Robots-Tag": "noindex, nofollow" } })
    }
    if (location.hostname === host) return Response.json({ authorized: false, enabled: true })
    if (location.search) return new Response(null, { status: 403 })
    return new Response("<h1>CMS</h1>", { headers: { "Content-Type": "text/html" } })
  }
  assert.ok(await checkSite(candidate.url, sha, false, request))
  assert.ok(await checkSite(host, sha, false, request))
  assert.deepEqual(
    requests.filter((path) => path.startsWith("/api/admin")),
    ["/api/admin", "/api/admin?action=session"],
  )
})

test("CLI failure reports the exit code and sanitized stderr", () => {
  const token = "example% token"
  const result = describeCliFailure(
    "deploy .",
    {
      code: 1,
      stderr:
        "\x1b[31mError: 403 Forbidden\x1b[0m\nAuthorization: Bearer arbitrary-value\n" +
        "VERCEL_TOKEN=" +
        encodeURIComponent(token) +
        "\n" +
        "token=" +
        token +
        "\nSet-Cookie: session=private-value\n::warning::unsafe command",
    },
    [token],
  )
  assert.match(result, /exit 1, type: authorization/)
  assert.match(result, /stderr:\n  \| Error: 403 Forbidden/)
  assert.match(result, /\n  \| ::warning::unsafe command/)
  for (const secret of [
    token,
    encodeURIComponent(token),
    "arbitrary-value",
    "private-value",
    "\x1b",
  ]) {
    assert.ok(!result.includes(secret))
  }
})

test("CLI failure reads structured stdout and reports spawn failures", () => {
  const result = describeCliFailure("deploy .", {
    code: 2,
    stdout: JSON.stringify({
      status: "error",
      reason: "invalid_target",
      message: "Unknown environment preview",
      next: { token: "must-not-be-logged" },
    }),
  })
  assert.match(result, /exit 2, type: invalid_target/)
  assert.match(result, /Unknown environment preview/)
  assert.doesNotMatch(result, /must-not-be-logged/)
  assert.match(describeCliFailure("alias set", { code: "ENOENT" }), /ENOENT, type: process/)
})

test("only the CLI startup account lookup error enables the project API retry", () => {
  const startupError = {
    code: 1,
    stderr: "Error: Not able to load user because of unexpected error: User not found. (404)",
  }
  assert.ok(cliAccountUnavailable(startupError))
  assert.match(describeCliFailure("deploy .", startupError), /exit 1, type: account-lookup/)
  assert.ok(!cliAccountUnavailable({ stderr: "Error: Deployment not found (404)" }))
  assert.ok(!cliAccountUnavailable({ stderr: "Error: Could not deploy: User not found (404)" }))
})

test("the alias gate requires both configured robots directives", async () => {
  async function request(url) {
    const location = new URL(url)
    if (location.pathname.endsWith(".json")) return Response.json({ revision: sha })
    assert.equal(location.pathname, "/blog/")
    return new Response(null, { headers: { "X-Robots-Tag": "noindex" } })
  }
  assert.equal(await checkSite(candidate.url, sha, false, request), false)
})
