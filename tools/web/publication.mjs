import { CmsError, safeSha } from "./cms-error.mjs"
import { postUrl, validNote } from "./content.mjs"
import { reviewStatus } from "./review.mjs"
import { gitRoot, repository } from "./targets.mjs"

async function servedPage(origin, path, sha, request, resolveRoute) {
  try {
    const marker = await request(origin + "/blog/build-version.json?revision=" + sha, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6_000),
    })
    if (!marker.ok || (await marker.json()).revision !== sha) return null
    const url = origin + (await resolveRoute(path))
    const page = await request(url + "?revision=" + sha, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(6_000),
    })
    return page.ok && page.headers.get("content-type")?.includes("text/html")
      ? { state: "published", url }
      : { state: "deploymentFailed" }
  } catch {
    return null
  }
}

async function productionFailure(api, run) {
  const id = Number(run.id)
  const attempt = run.run_attempt ? "/attempts/" + Number(run.run_attempt) : ""
  const { jobs } = await api(gitRoot + "/actions/runs/" + id + attempt + "/jobs?per_page=100")
  return jobs?.find((job) => job.name === "release-check")?.conclusion === "success"
    ? "deploymentFailed"
    : "buildFailed"
}

async function pendingState(api, target, sha, fallback) {
  const ref = await api(gitRoot + "/git/ref/heads/" + target.branch)
  return ref.object?.sha && ref.object.sha !== sha ? "superseded" : fallback
}

async function previewState(api, target, run, sha, path, request, resolveRoute) {
  const { jobs } = await api(
    gitRoot + "/actions/runs/" + Number(run.id) + "/jobs?filter=all&per_page=100",
  )
  // A failed-job rerun can inherit successful jobs from an earlier attempt.
  const latest = [...(jobs ?? [])].sort((a, b) => b.id - a.id)
  const verify = latest.find((job) => job.name === "verify")
  const deploy = latest.find((job) => job.name === "deploy-preview")
  const browser = latest.find((job) => job.name === "remote-browser")
  if (verify?.status && verify.status !== "completed") return { state: "building" }
  if (verify?.conclusion && verify.conclusion !== "success") return { state: "buildFailed" }

  if (!deploy) {
    if (run.status !== "completed") return { state: "building" }
    if (run.conclusion !== "success")
      return { state: verify?.conclusion === "success" ? "verificationFailed" : "buildFailed" }
    return (
      (await servedPage(target.blogOrigin, path, sha, request, resolveRoute)) ?? {
        state: await pendingState(api, target, sha, "deploying"),
      }
    )
  }
  if (deploy.status !== "completed") return { state: "deploying" }
  if (deploy.conclusion !== "success") {
    const live = await servedPage(target.blogOrigin, path, sha, request, resolveRoute)
    if (live?.state === "published") return { ...live, state: "manualPublished" }
    const credentials = deploy.steps?.find((step) => step.name === "Require Vercel preview token")
    return {
      state: await pendingState(
        api,
        target,
        sha,
        credentials?.conclusion === "failure" ? "credentialsRequired" : "deploymentFailed",
      ),
    }
  }
  if (browser?.status === "completed" && browser.conclusion !== "success") {
    return { state: await pendingState(api, target, sha, "verificationFailed") }
  }
  if (browser?.conclusion !== "success") return { state: "deploying" }
  return (
    (await servedPage(target.blogOrigin, path, sha, request, resolveRoute)) ?? {
      state: await pendingState(api, target, sha, "deploying"),
    }
  )
}

export async function publication(api, input, target, request = fetch, resolveRoute = postUrl) {
  const { path } = input
  let sha = safeSha(input.sha)
  if (!validNote(path)) throw new CmsError(400, "게시글 주소를 확인하세요.")
  const result = {}
  if (target.mode === "production" && input.review) {
    const review = await reviewStatus(api, target, input.review, input.reviewRef)
    if (review.state) return review
    sha = review.sha
    result.review = review.review
    result.deployedSha = sha
  }
  const query = new URLSearchParams({
    branch: target.branch,
    head_sha: sha,
    event: "push",
    per_page: "10",
  })
  const { workflow_runs: runs } = await api(
    gitRoot + "/actions/workflows/" + target.workflow + "/runs?" + query,
  )
  const run = runs?.find(
    (candidate) => candidate.head_sha === sha && candidate.head_branch === target.branch,
  )
  if (!run) return { ...result, state: "queued" }
  result.actions = "https://github.com/" + repository + "/actions/runs/" + Number(run.id)
  if (run.status === "queued" || run.status === "requested") return { ...result, state: "queued" }
  if (target.mode === "preview") {
    return {
      ...result,
      ...(await previewState(api, target, run, sha, path, request, resolveRoute)),
    }
  }
  if (run.status !== "completed") return { ...result, state: "building" }
  if (run.conclusion !== "success") {
    return { ...result, state: await productionFailure(api, run) }
  }
  return {
    ...result,
    ...((await servedPage(target.blogOrigin, path, sha, request, resolveRoute)) ?? {
      state: await pendingState(api, target, sha, "deploying"),
    }),
  }
}
