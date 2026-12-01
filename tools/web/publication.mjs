import { CmsError, safeSha } from "./cms-error.mjs"
import { postUrl, validNote } from "./content.mjs"
import { reviewStatus } from "./review.mjs"
import { gitRoot, repository } from "./targets.mjs"

async function servedPage(origin, path, sha, request) {
  try {
    const marker = await request(origin + "/blog/build-version.json?revision=" + sha, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6_000),
    })
    if (!marker.ok || (await marker.json()).revision !== sha) return null
    const url = origin + postUrl(path)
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

async function failedStage(api, target, run) {
  const id = Number(run.id)
  const attempt = run.run_attempt ? "/attempts/" + Number(run.run_attempt) : ""
  const { jobs } = await api(gitRoot + "/actions/runs/" + id + attempt + "/jobs?per_page=100")
  if (target.mode === "production") {
    const build = jobs?.find((job) => job.name === "release-check")
    if (build?.conclusion !== "success") return "buildFailed"
    return "deploymentFailed"
  }
  const verify = jobs?.find((job) => job.name === "verify")
  const build = verify?.steps?.find((step) =>
    ["Build Quartz preview", "Run npm run web:build"].includes(step.name),
  )
  if (build?.conclusion !== "success") return "buildFailed"
  return "verificationFailed"
}

export async function publication(api, input, target, request = fetch) {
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
  if (run.status !== "completed") return { ...result, state: "building" }
  if (run.conclusion !== "success") {
    if (target.mode === "preview") {
      const terminal = await previewDeploymentFailure(api, sha)
      if (terminal) return { ...result, state: terminal }
    }
    return { ...result, state: await failedStage(api, target, run) }
  }

  const live = await servedPage(target.blogOrigin, path, sha, request)
  if (live) return { ...result, ...live }
  if (target.mode === "preview") {
    const failure = await previewDeploymentFailure(api, sha)
    if (failure) return { ...result, state: failure }
  }
  const ref = await api(gitRoot + "/git/ref/heads/" + target.branch)
  if (ref.object?.sha && ref.object.sha !== sha) return { ...result, state: "superseded" }
  return { ...result, state: "deploying" }
}

async function previewDeploymentFailure(api, sha) {
  try {
    const { statuses } = await api(gitRoot + "/commits/" + sha + "/status")
    const hosting = statuses?.find(
      (item) => item.context === "Vercel" || item.context === "Vercel – pachylab-blog-preview",
    )
    return ["failure", "error"].includes(hosting?.state) ? "deploymentFailed" : null
  } catch {
    // Status metadata is optional. The actual revision marker is still required.
    return null
  }
}
