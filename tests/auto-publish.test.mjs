import assert from "node:assert/strict"
import { test } from "node:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  autoReviewPrefix,
  publicationFiles,
  reviewKey,
  scopeFromGit,
} from "../tools/web/auto-publish-scope.mjs"
import { protectedPublication, scheduleAutomaticPublication } from "../tools/web/auto-publish.mjs"
import { gitRoot, productionTarget, repository, repositoryId } from "../tools/web/targets.mjs"

const base = "a".repeat(40)
const sha = "b".repeat(40)
const note = "content/physical-ai/example.md"
const asset = "content/physical-ai/media/example/" + "c".repeat(32) + ".png"
const receipt = {
  path: note,
  sha,
  review: 12,
  reviewRef: autoReviewPrefix + "d".repeat(64),
}
const files = [
  { path: note, mode: "100644", sha: "e".repeat(40) },
  { path: asset, mode: "100644", sha: "f".repeat(40) },
]
const rules = [
  { type: "pull_request" },
  { type: "deletion" },
  { type: "non_fast_forward" },
  {
    type: "required_status_checks",
    parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: "release-check", integration_id: 15368 }],
    },
  },
]
const changed = files.map((file) => ({
  filename: file.path,
  sha: file.sha,
  status: "added",
}))
const pull = {
  number: 12,
  state: "open",
  draft: false,
  node_id: "PR_fixture",
  commits: 1,
  changed_files: 2,
  head: { ref: receipt.reviewRef, sha, repo: { id: repositoryId } },
  base: { ref: "v4", sha: base, repo: { id: repositoryId } },
}
const pullPath = gitRoot + "/pulls/12"

function fixture(options = {}) {
  const writes = []
  let reads = 0
  const api = async (path, method = "GET", data) => {
    if (method !== "GET") writes.push({ path, method, data })
    if (path === gitRoot) {
      return {
        id: repositoryId,
        full_name: repository,
        allow_auto_merge: options.enabled ?? true,
      }
    }
    if (path === gitRoot + "/rules/branches/v4?per_page=100") return options.rules ?? rules
    if (path === pullPath) {
      reads++
      return {
        ...pull,
        ...options.pull,
        ...(reads > 1 && options.latest),
      }
    }
    if (path === pullPath + "/files?per_page=100") return options.changed ?? changed
    if (path === gitRoot + "/git/ref/heads/v4") return { object: { sha: options.base ?? base } }
    if (path === "/graphql") {
      assert.equal(data.variables.input.expectedHeadOid, sha)
      assert.equal(data.variables.input.pullRequestId, pull.node_id)
      assert.equal(data.variables.input.includeStack, false)
      if (options.graphqlError) return { errors: [{ message: "Unavailable" }] }
      return {
        data: {
          enablePullRequestAutoMerge: {
            pullRequest: { headRefOid: sha, merged: false, autoMergeRequest: {} },
          },
        },
      }
    }
    if (path.startsWith(gitRoot + "/actions/workflows/deploy.yaml/runs?")) {
      return {
        workflow_runs: [
          {
            id: 71,
            head_sha: sha,
            head_branch: receipt.reviewRef,
            event: "pull_request",
            status: "completed",
            conclusion: options.check ?? "success",
            pull_requests: [{ number: receipt.review }],
          },
        ],
      }
    }
    if (path.startsWith(gitRoot + "/actions/runs/71/jobs?")) {
      return { jobs: [{ name: "release-check", conclusion: options.check ?? "success" }] }
    }
    if (path === pullPath + "/merge") {
      assert.equal(method, "PUT")
      assert.deepEqual(data, { sha, merge_method: "merge" })
      return { merged: true }
    }
    assert.fail(method + " " + path)
  }
  return {
    writes,
    schedule: () => scheduleAutomaticPublication(api, productionTarget, receipt, files, base),
  }
}

test("automatic scope admits one note and only its new regular image files", () => {
  const allowed = files.map((file) => ({ ...file, status: "added" }))
  assert.ok(publicationFiles(note, allowed))
  assert.ok(publicationFiles(note, [{ ...allowed[0], status: "modified" }]))
  for (const invalid of [
    [...allowed, { path: ".github/workflows/deploy.yaml", mode: "100644", status: "modified" }],
    [...allowed, { path: "content/other.md", mode: "100644", status: "added" }],
    [{ ...allowed[0], status: "removed" }],
    [{ ...allowed[0], mode: "120000" }],
    [allowed[0], { ...allowed[1], status: "modified" }],
    [allowed[0], { ...allowed[1], path: asset.replace("/example/", "/other/") }],
  ]) {
    assert.equal(publicationFiles(note, invalid), false)
  }
  assert.equal(publicationFiles("content/_drafts/example.md", allowed), false)
})

test("automatic scope is bound to the real commit, tree, parent and branch hash", () => {
  const cwd = mkdtempSync(join(tmpdir(), "pachylab-auto-test-"))
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" })
  try {
    git("init", "-q")
    git("config", "user.name", "Fixture")
    git("config", "user.email", "fixture@example.invalid")
    git("commit", "--allow-empty", "-qm", "Base")
    const parent = git("rev-parse", "HEAD").trim()
    mkdirSync(join(cwd, "content/physical-ai"), { recursive: true })
    writeFileSync(join(cwd, note), "Example\n")
    git("add", "--", note)
    const message = "Publish physical-ai/example.md"
    git("commit", "-qm", message)
    const head = git("rev-parse", "HEAD").trim()
    const tree = git("show", "-s", "--format=%T", head).trim()
    const ref = autoReviewPrefix + reviewKey({ message, tree, parents: [parent] })
    assert.equal(scopeFromGit(parent, head, ref, git), true)
    assert.equal(scopeFromGit(parent, head, autoReviewPrefix + "a".repeat(64), git), false)
    writeFileSync(join(cwd, "package.json"), "{}\n")
    git("add", "--", "package.json")
    git("commit", "--amend", "--no-edit", "-q")
    const altered = git("rev-parse", "HEAD").trim()
    const alteredTree = git("show", "-s", "--format=%T", altered).trim()
    const alteredRef =
      autoReviewPrefix + reviewKey({ message, tree: alteredTree, parents: [parent] })
    assert.equal(scopeFromGit(parent, altered, alteredRef, git), false)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test("auto-merge schedules the exact checked head through the native API", async () => {
  const f = fixture()
  assert.equal(await f.schedule(), "scheduled")
  assert.equal(f.writes.length, 1)
  assert.equal(f.writes[0].path, "/graphql")
})

test("auto-merge never writes when the scope, rules, base or head do not match", async () => {
  assert.ok(protectedPublication(rules))
  const unsafeRules = rules.filter((rule) => rule.type !== "required_status_checks")
  assert.equal(protectedPublication(unsafeRules), false)
  for (const [options, state] of [
    [{ enabled: false }, "disabled"],
    [{ rules: unsafeRules }, "policy"],
    [{ base: sha }, "manual"],
    [{ pull: { draft: true } }, "manual"],
    [{ pull: { head: { ...pull.head, sha: base } } }, "manual"],
    [{ changed: [{ ...changed[0], sha: base }, changed[1]] }, "manual"],
    [{ changed: [...changed, { filename: "package.json", status: "modified" }] }, "manual"],
  ]) {
    const f = fixture(options)
    assert.equal(await f.schedule(), state)
    assert.deepEqual(f.writes, [])
  }
})

test("provider failure preserves the review unless the exact required check has passed", async () => {
  const failed = fixture({
    graphqlError: true,
    latest: { mergeable: true, mergeable_state: "clean" },
    check: "failure",
  })
  assert.equal(await failed.schedule(), "unavailable")
  assert.equal(failed.writes.length, 1)
  const ready = fixture({
    graphqlError: true,
    latest: { mergeable: true, mergeable_state: "clean" },
  })
  assert.equal(await ready.schedule(), "merged")
  assert.equal(ready.writes.length, 2)
  assert.equal(ready.writes[1].path, pullPath + "/merge")
})
