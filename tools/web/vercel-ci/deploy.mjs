import { execFile as execFileCallback } from "node:child_process"
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { createArchiveDates } from "../../content/archive-dates.mjs"
import { previewTarget, repository, repositoryId } from "../targets.mjs"

const execFile = promisify(execFileCallback)
const projectId = "prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE"
const teamId = "team_cmRjT0RVd4OCy3A6wiAfkldA"
const alias = new URL(previewTarget.blogOrigin).hostname
const commitPattern = /^[a-f0-9]{40}$/
const deploymentPattern = /^dpl_[A-Za-z0-9]+$/

class PreviewReleaseError extends Error {}

export function trustedPreview(deployment) {
  if (
    (deployment?.projectId ?? deployment?.project?.id) !== projectId ||
    ![null, "preview"].includes(deployment.target) ||
    deployment.readyState !== "READY" ||
    !deploymentPattern.test(deployment.id) ||
    !/^pachylab-blog-preview-[a-z0-9-]+-pachylab\.vercel\.app$/.test(deployment.url)
  ) {
    throw new PreviewReleaseError(
      "Vercel did not identify a ready Preview deployment of pachylab-blog-preview.",
    )
  }
  return deployment
}

export async function publishPreview({ sha, checkBranch, lookup, stage, checkSite, assign }) {
  if (!commitPattern.test(sha))
    throw new PreviewReleaseError("The workflow revision is not a full Git SHA.")
  await checkBranch(sha)
  const previous = trustedPreview(await lookup(alias))
  if (previous.meta?.pachylabRevision === sha) {
    if (await checkSite(alias, sha, false)) return previous
  }
  const candidate = trustedPreview(await stage(sha))
  if (
    candidate.meta?.pachylabRevision !== sha ||
    candidate.meta?.pachylabBranch !== previewTarget.branch
  ) {
    throw new PreviewReleaseError(
      "The staged Vercel deployment does not match the checked GitHub revision.",
    )
  }
  if (!(await checkSite(candidate.url, sha, false))) {
    throw new PreviewReleaseError(
      "The staged Preview does not serve the checked SHA and CMS endpoint.",
    )
  }
  await checkBranch(sha)
  if ((await lookup(alias)).id !== previous.id) {
    throw new PreviewReleaseError(
      "The Preview alias changed during this run. Retry from the branch tip.",
    )
  }
  try {
    await assign(candidate)
    if (!(await checkSite(alias, sha, true)) || (await lookup(alias)).id !== candidate.id) {
      throw new PreviewReleaseError(
        "The existing Preview address did not serve the checked deployment.",
      )
    }
  } catch (error) {
    try {
      if ((await lookup(alias)).id === candidate.id) {
        await assign(previous)
        if ((await lookup(alias)).id !== previous.id)
          throw new PreviewReleaseError("Preview rollback not confirmed.")
      }
    } catch {
      throw new PreviewReleaseError(
        "Preview verification failed, and the previous alias could not be restored.",
      )
    }
    throw error
  }
  return candidate
}

export async function checkSite(host, sha, wait, request = fetch) {
  const attempts = wait ? 10 : 2
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const options = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5_000) }
      const origin = "https://" + host
      const [marker, home] = await Promise.all([
        request(origin + "/blog/build-version.json?revision=" + sha, options),
        request(origin + "/blog/", { ...options, method: "HEAD", redirect: "follow" }),
      ])
      const robots = home.headers.get("x-robots-tag") ?? ""
      if (
        home.ok &&
        (!home.redirected || new URL(home.url).origin === origin) &&
        /\bnoindex\b/i.test(robots) &&
        /\bnofollow\b/i.test(robots) &&
        marker.ok &&
        (await marker.json()).revision === sha
      ) {
        const publicAddress = host === alias
        const cms = await request(
          origin + (publicAddress ? "/api/admin?action=session" : "/api/admin"),
          options,
        )
        if (
          cms.ok &&
          (publicAddress
            ? (await cms.json()).authorized === false
            : cms.headers.get("content-type")?.includes("text/html"))
        )
          return true
      }
    } catch {
      // Deployment routing and alias propagation can take several seconds.
    }
    if (attempt + 1 < attempts) await delay(2000)
  }
  return false
}

function environmentValid(env) {
  return (
    env.GITHUB_ACTIONS === "true" &&
    env.GITHUB_EVENT_NAME === "push" &&
    env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) &&
    env.GITHUB_REF === "refs/heads/" + previewTarget.branch &&
    commitPattern.test(env.GITHUB_SHA ?? "")
  )
}

function apiFailure(action, error) {
  const status = Number.isInteger(error?.status) ? " (HTTP " + error.status + ")" : ""
  // Provider response bodies may contain credentials. Do not emit them.
  return new PreviewReleaseError(action + " failed" + status + ".")
}

export function createPreviewApi({ token, request = fetch }) {
  if (typeof token !== "string" || !token) throw new PreviewReleaseError("Missing Preview token.")
  async function call(path, data) {
    const response = await request("https://api.vercel.com" + path + "?teamId=" + teamId, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        ...(data && { "Content-Type": "application/json" }),
      },
      ...(data && { body: JSON.stringify(data) }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw apiFailure("Vercel project API request", response)
    return response.json().catch(() => null)
  }
  return {
    lookup(host) {
      if (host !== alias && !deploymentPattern.test(host))
        throw new PreviewReleaseError("Unexpected Preview lookup target.")
      return call("/v13/deployments/" + encodeURIComponent(host))
    },
    assign(candidate) {
      return call("/v2/deployments/" + trustedPreview(candidate).id + "/aliases", { alias })
    },
  }
}

async function stageWithProjectApi({ source, sha, archiveDates, token, lookup }) {
  const [{ createDeployment }, { getTransformedRoutes }] = await Promise.all([
    import("@vercel/client"),
    import("@vercel/routing-utils"),
  ])
  const config = JSON.parse(await readFile(join(source, "vercel.json"), "utf8"))
  const { routes, error } = getTransformedRoutes(config)
  if (error) throw apiFailure("Vercel routing configuration", error)
  const events = createDeployment(
    { token, path: source, teamId, isDirectory: true },
    {
      name: "pachylab-blog-preview",
      project: projectId,
      target: "preview",
      autoAssignCustomDomains: false,
      routes: routes ?? [],
      build: {
        env: {
          PACHYLAB_PREVIEW_REVISION: sha,
          PACHYLAB_PREVIEW_GIT_DATES: archiveDates,
        },
      },
      meta: { pachylabRevision: sha, pachylabBranch: previewTarget.branch },
      projectSettings: {
        framework: null,
        buildCommand: "npm run web:deploy",
        outputDirectory: "public",
        nodeVersion: "22.x",
      },
    },
  )
  for await (const event of events) {
    if (event.type === "error") throw apiFailure("Vercel Preview creation", event.payload)
    if (event.type !== "created") continue
    const id = event.payload?.id
    if (!deploymentPattern.test(id))
      throw new PreviewReleaseError("Vercel did not return a deployment ID.")
    console.log("Created Vercel Preview " + id + " through the Deployments API.")
    const deadline = Date.now() + 8 * 60_000
    while (Date.now() < deadline) {
      const deployment = await lookup(id)
      if (deployment.readyState === "READY") return deployment
      if (["ERROR", "CANCELED"].includes(deployment.readyState)) {
        throw apiFailure("Vercel Preview " + deployment.readyState.toLowerCase())
      }
      await delay(3000)
    }
    throw new PreviewReleaseError(
      "The Vercel Preview build did not become ready within eight minutes.",
    )
  }
  throw new PreviewReleaseError("The Vercel Deployments API did not report a created deployment.")
}

async function run() {
  const { VERCEL_TOKEN, GH_TOKEN, GITHUB_SHA } = process.env
  if (!environmentValid(process.env) || !VERCEL_TOKEN || !GH_TOKEN) {
    throw new PreviewReleaseError(
      "The deploy job must be an authenticated push run for pachylab/blog codex/mvp.",
    )
  }
  const checkout = await execFile("git", ["rev-parse", "HEAD"])
  if (checkout.stdout.trim() !== GITHUB_SHA) {
    throw new PreviewReleaseError("The checkout does not match the commit verified by this run.")
  }

  const scratch = await mkdtemp(join(tmpdir(), "pachylab-preview-"))
  try {
    const source = join(scratch, "source")
    await mkdir(source)
    const { lookup, assign } = createPreviewApi({ token: VERCEL_TOKEN })
    async function checkBranch(sha) {
      const response = await fetch(
        "https://api.github.com/repos/" + repository + "/git/ref/heads/" + previewTarget.branch,
        {
          headers: { Authorization: "Bearer " + GH_TOKEN, "X-GitHub-Api-Version": "2022-11-28" },
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        },
      )
      if (!response.ok || (await response.json()).object?.sha !== sha) {
        throw new PreviewReleaseError(
          "GitHub did not confirm this revision as the current codex/mvp tip.",
        )
      }
    }

    const deployment = await publishPreview({
      sha: GITHUB_SHA,
      checkBranch,
      lookup,
      checkSite,
      async stage(sha) {
        const archiveDates = await createArchiveDates(sha)
        const archive = join(scratch, "source.tar")
        await execFile("git", ["archive", "--format=tar", "--output=" + archive, sha])
        await execFile("tar", ["-xf", archive, "-C", source])
        return stageWithProjectApi({
          source,
          sha,
          archiveDates,
          token: VERCEL_TOKEN,
          lookup,
        })
      },
      assign,
    })
    console.log(
      "Verified " + GITHUB_SHA + " on " + previewTarget.blogOrigin + " (" + deployment.id + ").",
    )
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(
      error instanceof PreviewReleaseError
        ? error.message
        : "Preview release failed. Inspect the deployment and current alias.",
    )
    process.exitCode = 1
  })
}
