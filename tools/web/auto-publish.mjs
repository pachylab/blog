import { autoReviewPattern, publicationFiles } from "./auto-publish-scope.mjs"
import { gitRoot, repository, repositoryId } from "./targets.mjs"

const shaPattern = /^[a-f0-9]{40}$/
const requiredCheckApp = 15368
const mutation = `mutation EnablePublication($input: EnablePullRequestAutoMergeInput!) {
  enablePullRequestAutoMerge(input: $input) {
    pullRequest { id headRefOid merged autoMergeRequest { enabledAt } }
  }
}`

export function protectedPublication(rules) {
  return (
    Array.isArray(rules) &&
    ["pull_request", "deletion", "non_fast_forward"].every((type) =>
      rules.some((rule) => rule.type === type),
    ) &&
    rules.some(
      (rule) =>
        rule.type === "required_status_checks" &&
        rule.parameters?.strict_required_status_checks_policy === true &&
        rule.parameters.required_status_checks?.some(
          (check) =>
            check.context === "release-check" && check.integration_id === requiredCheckApp,
        ),
    )
  )
}

function matchesPull(pull, receipt, base) {
  return (
    pull?.number === receipt.review &&
    pull.state === "open" &&
    pull.draft === false &&
    pull.head?.ref === receipt.reviewRef &&
    pull.head.sha === receipt.sha &&
    pull.head.repo?.id === repositoryId &&
    pull.base?.ref === "v4" &&
    pull.base.repo?.id === repositoryId &&
    pull.base.sha === base &&
    pull.commits === 1
  )
}

async function checksPassed(api, pull) {
  const query = new URLSearchParams({
    branch: pull.head.ref,
    head_sha: pull.head.sha,
    event: "pull_request",
    per_page: "10",
  })
  const { workflow_runs: runs } = await api(
    gitRoot + "/actions/workflows/deploy.yaml/runs?" + query,
  )
  const run = runs?.find(
    (item) =>
      item.head_sha === pull.head.sha &&
      item.head_branch === pull.head.ref &&
      item.event === "pull_request" &&
      item.pull_requests?.some((entry) => entry.number === pull.number),
  )
  if (
    run?.status !== "completed" ||
    run.conclusion !== "success" ||
    !Number.isSafeInteger(run.id) ||
    run.id < 1
  ) {
    return false
  }
  const { jobs } = await api(gitRoot + "/actions/runs/" + run.id + "/jobs?per_page=100")
  return jobs?.some(
    (job) => job.name === "release-check" && job.conclusion === "success",
  )
}

// Only the authenticated article-publish endpoint calls this after a validated save.
// No secrets are stored, and a saved review remains available on any scheduling failure.
export async function scheduleAutomaticPublication(api, target, receipt, files, base) {
  if (
    target.mode !== "production" ||
    target.branch !== "v4" ||
    !autoReviewPattern.test(receipt.reviewRef ?? "") ||
    !Number.isSafeInteger(receipt.review) ||
    receipt.review < 1 ||
    !shaPattern.test(receipt.sha ?? "") ||
    !shaPattern.test(base ?? "")
  ) {
    return "manual"
  }
  try {
    const repo = await api(gitRoot)
    if (repo.id !== repositoryId || repo.full_name !== repository) return "manual"
    if (repo.allow_auto_merge !== true) return "disabled"
    const rules = await api(gitRoot + "/rules/branches/v4?per_page=100")
    if (!protectedPublication(rules)) return "policy"
    const path = gitRoot + "/pulls/" + receipt.review
    const pull = await api(path)
    if (pull.merged === true && pull.head?.sha === receipt.sha) return "merged"
    if (!matchesPull(pull, receipt, base)) return "manual"

    const changed = await api(path + "/files?per_page=100")
    if (
      !Array.isArray(changed) ||
      changed.length !== files.length ||
      changed.length !== pull.changed_files
    ) {
      return "manual"
    }
    const expected = new Map(files.map((file) => [file.path, file]))
    const scope = changed.map((file) => ({
      path: file.filename,
      status: file.status,
      mode: expected.get(file.filename)?.mode,
    }))
    if (
      !publicationFiles(receipt.path, scope) ||
      changed.some(
        (file) => expected.get(file.filename)?.sha !== file.sha || file.previous_filename,
      )
    ) {
      return "manual"
    }
    const ref = await api(gitRoot + "/git/ref/heads/v4")
    if (ref.object?.sha !== base) return "manual"
    if (pull.auto_merge) return "scheduled"
    if (typeof pull.node_id !== "string" || !pull.node_id) return "manual"

    // GitHub itself waits for required checks and branch protection. The head SHA
    // is bound to the request; native auto-merge survives logout and tab closure.
    try {
      const response = await api("/graphql", "POST", {
        query: mutation,
        variables: {
          input: {
            pullRequestId: pull.node_id,
            expectedHeadOid: receipt.sha,
            mergeMethod: "MERGE",
            includeStack: false,
          },
        },
      })
      const result = response.data?.enablePullRequestAutoMerge?.pullRequest
      if (!response.errors?.length && result?.headRefOid === receipt.sha) {
        if (result.merged) return "merged"
        if (result.autoMergeRequest) return "scheduled"
      }
    } catch {
      // A very fast check may already have made the PR mergeable. Verify again.
    }
    const latest = await api(path)
    if (latest.merged === true && latest.head?.sha === receipt.sha) return "merged"
    if (!matchesPull(latest, receipt, base)) return "manual"
    if (latest.auto_merge) return "scheduled"
    if (
      latest.mergeable !== true ||
      latest.mergeable_state !== "clean" ||
      !(await checksPassed(api, latest))
    ) {
      return "unavailable"
    }
    const current = await api(gitRoot + "/git/ref/heads/v4")
    if (current.object?.sha !== base) return "manual"
    // Required rules still apply; never bypass protection or force-push.
    const merged = await api(path + "/merge", "PUT", {
      sha: receipt.sha,
      merge_method: "merge",
    })
    return merged?.merged === true ? "merged" : "unavailable"
  } catch {
    return "unavailable"
  }
}
