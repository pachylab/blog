import { CmsError, safeSha } from "./cms-error.mjs"
import { postUrl, validNote } from "./content.mjs"
import { reviewStatus } from "./review.mjs"
import { gitRoot, pagesOrigin, repository } from "./targets.mjs"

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

function indexKey(value) {
  return decodeURIComponent(value)
    .normalize("NFC")
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")
    .replace(/^blog\//, "")
    .replace(/\.(?:md|html)$/, "")
    .replace(/\/index$/, "")
}

// Vercel cleanUrls may redirect a deleted .html or slash variant before
// returning its final 404. Follow only bounded, same-document normalization.
async function removedRoute(origin, route, sha, request, options) {
  let url = new URL(route, origin)
  const key = indexKey(url.pathname)
  const seen = new Set()
  for (let step = 0; step <= 5; step++) {
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      !url.pathname.startsWith("/blog/") ||
      indexKey(url.pathname) !== key
    )
      return false
    url.hash = ""
    url.searchParams.set("revision", sha)
    if (seen.has(url.href)) return false
    seen.add(url.href)
    const page = await request(url.href, { ...options, method: "HEAD", redirect: "manual" })
    if ([404, 410].includes(page.status)) return true
    if (![301, 302, 303, 307, 308].includes(page.status)) return false
    const location = page.headers.get("location")
    if (!location) return false
    url = new URL(location, url)
  }
  return false
}

async function missingFromIndexes(origin, routes, request, options) {
  const keys = new Set(routes.map(indexKey))
  const resources = ["/blog/static/contentIndex.json", "/blog/sitemap.xml", "/blog/index.xml"]
  const responses = await Promise.all(resources.map((path) => request(origin + path, options)))
  if (responses.some((response) => !response.ok)) return false
  const [index, sitemap, feed] = await Promise.all([
    responses[0].json(),
    responses[1].text(),
    responses[2].text(),
  ])
  if (!index || typeof index !== "object" || Array.isArray(index)) return false
  if (!sitemap.includes("<urlset") || !feed.includes("<rss")) return false
  for (const [slug, item] of Object.entries(index)) {
    if (keys.has(indexKey(slug))) return false
    if ((item.links ?? []).some((link) => keys.has(indexKey(link)))) return false
  }
  for (const xml of [sitemap, feed]) {
    for (const match of xml.matchAll(/<(?:loc|link|guid)>(https?:[^<]+)<\/(?:loc|link|guid)>/g)) {
      if (keys.has(indexKey(new URL(match[1].replaceAll("&amp;", "&")).pathname))) return false
    }
  }
  return true
}

export async function verifyUnpublished(target, sha, routes, request = fetch, indexes = false) {
  if (
    !Array.isArray(routes) ||
    !routes.length ||
    !routes.every((route) => typeof route === "string" && route.startsWith("/blog/"))
  )
    return false
  try {
    const origins = [...new Set([target.blogOrigin, target.legacyAdminOrigin, pagesOrigin])]
    const verified = await Promise.all(
      origins.map(async (origin) => {
        const options = {
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(6_000),
        }
        const marker = await request(origin + "/blog/build-version.json?revision=" + sha, options)
        if (!marker.ok || (await marker.json()).revision !== sha) return false
        const pages = await Promise.all(
          routes.map((route) => removedRoute(origin, route, sha, request, options)),
        )
        if (!pages.every(Boolean)) return false
        if (indexes && !(await missingFromIndexes(origin, routes, request, options))) return false
        const confirmed = await request(
          origin + "/blog/build-version.json?revision=" + sha,
          options,
        )
        return confirmed.ok && (await confirmed.json()).revision === sha
      }),
    )
    return verified.every(Boolean)
  } catch {
    return false
  }
}

async function productionState(api, target, run, sha, path, request, resolveRoute, withdrawing) {
  // Pages is a temporary compatibility deployment, not the publication authority.
  const { jobs } = await api(
    gitRoot + "/actions/runs/" + Number(run.id) + "/jobs?filter=all&per_page=100",
  )
  const latest = [...(jobs ?? [])].sort((a, b) => b.id - a.id)
  const build = latest.find((job) => job.name === "release-check")
  const deploy = latest.find((job) => job.name === "deploy-production")
  if (build?.conclusion && build.conclusion !== "success")
    return { state: await pendingState(api, target, sha, "buildFailed") }
  if (!deploy) {
    return {
      state: await pendingState(
        api,
        target,
        sha,
        run.status === "completed" ? "unconfirmed" : "building",
      ),
    }
  }
  if (deploy.status !== "completed") return { state: "deploying" }
  if (deploy.conclusion !== "success") {
    const missing = deploy.steps?.find((step) => step.name === "Require production credentials")
    return {
      state: await pendingState(
        api,
        target,
        sha,
        missing?.conclusion === "failure" ? "credentialsRequired" : "deploymentFailed",
      ),
    }
  }
  if (build?.conclusion !== "success") return { state: "unconfirmed" }
  if (withdrawing) {
    const pages = latest.find((job) => job.name === "deploy-pages")
    if (pages?.conclusion && pages.conclusion !== "success") return { state: "deploymentFailed" }
    if (pages?.conclusion !== "success") return { state: "deploying" }
    if (withdrawing === "withdraw") {
      // A later release can preserve a withdrawal. Require the original merge
      // to be an ancestor, the source to remain absent, and the exact current
      // release and its indexes to pass on every public host.
      const currentRef = gitRoot + "/git/ref/heads/" + target.branch
      const live = safeSha((await api(currentRef)).object?.sha)
      if (live !== sha) {
        const comparison = await api(gitRoot + "/compare/" + sha + "..." + live + "?per_page=1")
        if (comparison.status !== "ahead" || comparison.merge_base_commit?.sha !== sha)
          return { state: "superseded" }
      }
      const routes = await resolveRoute(path)
      const hidden = await verifyUnpublished(target, live, routes, request, true)
      const unchanged = (await api(currentRef)).object?.sha === live
      if (hidden && unchanged) return { state: "unpublished", deployedSha: live }
      return { state: await pendingState(api, target, sha, "deploying") }
    }
    const routes = await resolveRoute(path)
    const hidden = await verifyUnpublished(target, sha, routes, request)
    return { state: hidden ? "unpublished" : await pendingState(api, target, sha, "deploying") }
  }
  return (
    (await servedPage(target.blogOrigin, path, sha, request, resolveRoute)) ?? {
      state: await pendingState(api, target, sha, "deploying"),
    }
  )
}

async function pendingState(api, target, sha, fallback) {
  const ref = await api(gitRoot + "/git/ref/heads/" + target.branch)
  return ref.object?.sha && ref.object.sha !== sha ? "superseded" : fallback
}

// Actions reports the step name from the workflow revision that produced each run.
const previewFailureStages = new Map([
  ["Install project dependencies", "dependencies"],
  ["Run npm ci", "dependencies"],
  ["Check TypeScript", "types"],
  ["Validate content registry and documents", "contentValidation"],
  // Archived runs used a separate Prettier gate for authored Markdown.
  ["Check content Markdown formatting", "markdownFormat"],
  ["Check repository formatting", "repositoryFormat"],
  ["Run npm run check", "typesOrFormat"],
  ["Run automated tests", "tests"],
  ["Run npm test", "tests"],
  ["Build Pages candidate", "pagesBuild"],
  ["Build Quartz preview", "previewBuild"],
  ["Install Vercel deployment dependencies", "dependencies"],
  ["Run npm ci --prefix tools/web/vercel-ci --ignore-scripts --no-audit --no-fund", "dependencies"],
  ["Deploy verified revision to Vercel Preview", "vercel"],
  ["Install browser test dependencies", "dependencies"],
  ["Run npm ci --prefix tools/web/verification --no-audit --no-fund", "dependencies"],
  ["Install Chromium", "dependencies"],
  [
    "Run tools/web/verification/node_modules/.bin/playwright install --with-deps chromium",
    "dependencies",
  ],
  ["Verify hosted Preview in Chromium", "browser"],
])

function failedPreviewJob(job) {
  if (job.conclusion !== "failure") return { state: "workflowFailed", failureStage: "interrupted" }
  const step = job.steps?.find((item) => item.conclusion === "failure")
  let failureStage = previewFailureStages.get(step?.name)
  if (
    !failureStage &&
    job.name === "remote-browser" &&
    step?.name?.startsWith("Run node tools/web/verification/check.mjs ")
  ) {
    failureStage = "browser"
  }
  if (failureStage === "vercel") return { state: "deploymentFailed", failureStage }
  if (failureStage === "browser") return { state: "verificationFailed", failureStage }
  return { state: "workflowFailed", failureStage: failureStage ?? "unknown" }
}

async function currentFailure(api, target, sha, failure) {
  const state = await pendingState(api, target, sha, failure.state)
  return state === failure.state ? failure : { state }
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
  if (verify?.conclusion && verify.conclusion !== "success") return failedPreviewJob(verify)

  if (!deploy) {
    if (run.status !== "completed") return { state: "building" }
    if (run.conclusion !== "success") return { state: "workflowFailed", failureStage: "unknown" }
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
    const failure =
      credentials?.conclusion === "failure"
        ? { state: "credentialsRequired" }
        : failedPreviewJob(deploy)
    return currentFailure(api, target, sha, failure)
  }
  if (browser?.status === "completed" && browser.conclusion !== "success") {
    const failure = failedPreviewJob(browser)
    return currentFailure(api, target, sha, failure)
  }
  if (run.status === "completed" && !browser) {
    return run.conclusion === "success"
      ? { state: "unconfirmed" }
      : { state: "workflowFailed", failureStage: "unknown" }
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
  const withdrawing =
    target.mode === "production" && ["unpublish", "withdraw"].includes(input.intent)
      ? input.intent
      : false
  let sha = safeSha(input.sha)
  if (!validNote(path)) throw new CmsError(400, "게시글 주소를 확인하세요.")
  const result = {}
  if (withdrawing === "withdraw" && !input.review)
    throw new CmsError(400, "삭제 검토 요청을 확인하세요.")
  if (target.mode === "production" && input.review) {
    const review = await reviewStatus(api, target, input.review, input.reviewRef)
    if (review.state === "autoMergePending") {
      const query = new URLSearchParams({
        branch: input.reviewRef,
        head_sha: review.sha,
        event: "pull_request",
        per_page: "10",
      })
      const { workflow_runs: runs } = await api(
        gitRoot + "/actions/workflows/" + target.workflow + "/runs?" + query,
      )
      const run = runs?.find(
        (candidate) =>
          candidate.head_sha === review.sha && candidate.head_branch === input.reviewRef,
      )
      const actions =
        Number.isSafeInteger(run?.id) && run.id > 0
          ? "https://github.com/" + repository + "/actions/runs/" + run.id
          : undefined
      return {
        state:
          run?.status === "completed" && run.conclusion !== "success"
            ? "reviewCheckFailed"
            : "autoMergePending",
        review: review.review,
        actions,
      }
    }
    if (review.state) return review
    if (withdrawing === "withdraw" && review.headSha !== sha)
      throw new CmsError(409, "삭제 검토 요청의 버전이 달라졌습니다.")
    sha = review.sha
    result.review = review.review
    result.reviewHeadSha = review.headSha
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
  const runId = Number(run.id)
  if (!Number.isSafeInteger(runId) || runId < 1) {
    throw new CmsError(502, "GitHub Actions 실행 번호를 확인할 수 없습니다.")
  }
  result.actions = "https://github.com/" + repository + "/actions/runs/" + runId
  if (run.status === "queued" || run.status === "requested") return { ...result, state: "queued" }
  if (target.mode === "preview") {
    return {
      ...result,
      ...(await previewState(api, target, run, sha, path, request, resolveRoute)),
    }
  }
  return {
    ...result,
    ...(await productionState(api, target, run, sha, path, request, resolveRoute, withdrawing)),
  }
}
