import { execFile as execFileCallback } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { createArchiveDates } from "../../content/archive-dates.mjs"
import { productionTarget, repository, repositoryId } from "../targets.mjs"
import { verifyBlog } from "../verification/public-domain.mjs"

const execFile = promisify(execFileCallback)
const projectId = "prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE"
const teamId = "team_cmRjT0RVd4OCy3A6wiAfkldA"
const alias = new URL(productionTarget.legacyAdminOrigin).hostname
const shaPattern = /^[a-f0-9]{40}$/
const idPattern = /^dpl_[A-Za-z0-9]+$/
const urlPattern = /^pachylab-blog-preview-[a-z0-9-]+-pachylab\.vercel\.app$/

export function trustedProduction(deployment, sha) {
  if (
    (deployment?.projectId ?? deployment?.project?.id) !== projectId ||
    deployment.target !== "production" ||
    deployment.readyState !== "READY" ||
    !idPattern.test(deployment.id) ||
    !urlPattern.test(deployment.url) ||
    (sha &&
      (deployment.meta?.pachylabRevision !== sha ||
        deployment.meta?.pachylabBranch !== productionTarget.branch))
  ) {
    throw new Error("Unexpected Vercel Production deployment or revision.")
  }
  return deployment
}

// All mutating operations are injected so ordering, failure and rollback can be tested.
export async function publishProduction({
  sha,
  checkBranch,
  lookup,
  stage,
  verify,
  promote,
  rollback,
}) {
  if (!shaPattern.test(sha)) throw new Error("Invalid production revision.")
  await checkBranch(sha)
  const previous = trustedProduction(await lookup(alias))
  if (previous.meta?.pachylabRevision === sha && (await verify(alias, sha, true))) return previous
  const candidate = trustedProduction(await stage(sha), sha)
  if (candidate.id === previous.id) throw new Error("Expected a separate staged deployment.")
  if ((await lookup(alias)).id !== previous.id)
    throw new Error("Production changed while staging; do not promote.")
  if (!(await verify(candidate.url, sha, false)))
    throw new Error("Staged production smoke test failed.")
  await checkBranch(sha)
  if ((await lookup(alias)).id !== previous.id)
    throw new Error("Production changed before promotion; do not overwrite.")
  try {
    await promote(candidate.id)
    if (!(await verify(alias, sha, true)) || (await lookup(alias)).id !== candidate.id)
      throw new Error("Production did not serve the verified deployment.")
  } catch {
    // Never roll back a concurrent release by another actor.
    try {
      const current = await lookup(alias)
      if (current.id === candidate.id) {
        await rollback(previous.id)
        if ((await lookup(alias)).id !== previous.id) throw new Error("Rollback not confirmed.")
      } else if (current.id !== previous.id) {
        throw new Error("Production changed independently.")
      } else {
        // An asynchronous promotion might still be in progress; do not assert recovery.
        throw new Error("Promotion outcome is not confirmed.")
      }
    } catch {
      throw new Error("Production promotion failed; inspect current aliases and rollback status.")
    }
    throw new Error("Production verification failed; previous alias restored.")
  }
  return candidate
}

async function readProbeBody(response, method) {
  try {
    return response ? await response[method]() : null
  } catch {
    return null
  }
}

export async function verifyProduction(
  host,
  sha,
  published,
  request = fetch,
  pause = delay,
  report = () => {},
) {
  const origin = "https://" + host
  const attempts = published ? 24 : 3
  for (let attempt = 0; attempt < attempts; attempt++) {
    // An expired signal is permanently aborted. Allocate one for each retry.
    const options = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) }
    const results = await Promise.allSettled(
      [
        "/blog/build-version.json?revision=" + sha,
        "/blog/",
        "/api/admin",
        "/api/admin?action=session",
      ].map(async (path) => request(origin + path, options)),
    )
    const [marker, home, admin, session] = results.map((result) =>
      result.status === "fulfilled" ? result.value : null,
    )
    const [markerBody, homeBody, sessionBody] = await Promise.all([
      readProbeBody(marker, "json"),
      readProbeBody(home, "text"),
      readProbeBody(session, "json"),
    ])
    const checks = {
      revision: marker?.ok === true && markerBody?.revision === sha,
      home:
        home?.ok === true &&
        home.headers.get("content-type")?.includes("text/html") === true &&
        typeof homeBody === "string" &&
        homeBody.includes("Pachylab Blog"),
      admin:
        admin?.ok === true && admin.headers.get("content-type")?.includes("text/html") === true,
      session: published
        ? session?.ok === true &&
          sessionBody?.enabled === true &&
          sessionBody.authorized === false &&
          sessionBody.mode === "production"
        : session?.status === 403 && sessionBody?.error === "설정된 관리자 주소에서 접속하세요.",
    }
    if (Object.values(checks).every(Boolean)) return true
    if (attempt === 0 || attempt + 1 === attempts) {
      // Only fixed labels, HTTP status codes and booleans. Never emit response bodies or headers.
      report({
        phase: published ? "public" : "staged",
        attempt: attempt + 1,
        status: {
          marker: marker?.status ?? null,
          home: home?.status ?? null,
          admin: admin?.status ?? null,
          session: session?.status ?? null,
        },
        checks,
        sessionEnabled: sessionBody?.enabled === true,
        sessionUnauthenticated: sessionBody?.authorized === false,
        sessionProduction: sessionBody?.mode === "production",
      })
    }
    if (attempt + 1 < attempts) await pause(3000)
  }
  return false
}

export function productionEnvironment(env) {
  return (
    env.GITHUB_ACTIONS === "true" &&
    env.GITHUB_EVENT_NAME === "push" &&
    env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) &&
    env.GITHUB_REF === "refs/heads/" + productionTarget.branch &&
    shaPattern.test(env.GITHUB_SHA ?? "")
  )
}

async function run() {
  const { VERCEL_TOKEN, GH_TOKEN, GITHUB_SHA } = process.env
  if (!productionEnvironment(process.env) || !VERCEL_TOKEN || !GH_TOKEN)
    throw new Error("Production requires authenticated v4 push context.")
  if ((await execFile("git", ["rev-parse", "HEAD"])).stdout.trim() !== GITHUB_SHA)
    throw new Error("Checkout revision mismatch.")

  async function api(path, body) {
    const response = await fetch("https://api.vercel.com" + path + "?teamId=" + teamId, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + VERCEL_TOKEN,
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error("Vercel API returned HTTP " + response.status + ".")
    return response.json().catch(() => null)
  }
  const lookup = (value) => api("/v13/deployments/" + encodeURIComponent(value))
  async function checkBranch(sha) {
    const response = await fetch("https://api.github.com/repos/" + repository + "/branches/v4", {
      headers: { Authorization: "Bearer " + GH_TOKEN, "X-GitHub-Api-Version": "2022-11-28" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error("Unable to verify protected v4.")
    const branch = await response.json()
    if (branch.protected !== true || branch.commit?.sha !== sha)
      throw new Error("v4 is not protected or this revision is no longer its tip.")
  }

  const scratch = await mkdtemp(join(tmpdir(), "pachylab-production-"))
  try {
    const source = join(scratch, "source")
    await mkdir(source)
    const result = await publishProduction({
      sha: GITHUB_SHA,
      checkBranch,
      lookup,
      async verify(host, revision, published) {
        const report = (diagnostic) => {
          console.warn("Production smoke check: " + JSON.stringify(diagnostic))
        }
        const valid = await verifyProduction(host, revision, published, fetch, delay, report)
        if (!valid || !published) return valid
        const publicDomain = await verifyBlog(productionTarget.blogOrigin, revision, true)
        console.log("Official public domain: " + (publicDomain ? "PASS" : "FAIL"))
        return publicDomain
      },
      async stage(sha) {
        const archiveDates = await createArchiveDates(sha)
        const archive = join(scratch, "source.tar")
        await execFile("git", ["archive", "--format=tar", "--output=" + archive, sha])
        await execFile("tar", ["-xf", archive, "-C", source])
        const [{ createDeployment }, { getTransformedRoutes }] = await Promise.all([
          import("@vercel/client"),
          import("@vercel/routing-utils"),
        ])
        const config = JSON.parse(await readFile(join(source, "vercel.json"), "utf8"))
        const { routes, error } = getTransformedRoutes(config)
        if (error) throw new Error("Invalid Vercel routing configuration.")
        // Upload only the exact Git archive; no tokens or checkout configuration.
        const events = createDeployment(
          { token: VERCEL_TOKEN, path: source, teamId, isDirectory: true },
          {
            name: "pachylab-blog-preview",
            project: projectId,
            target: "production",
            autoAssignCustomDomains: false,
            routes: routes ?? [],
            gitMetadata: {
              ci: true,
              ciType: "github-actions",
              remoteUrl: "https://github.com/" + repository + ".git",
              commitRef: productionTarget.branch,
              commitSha: sha,
              dirty: false,
            },
            build: { env: { PACHYLAB_PRODUCTION_GIT_DATES: archiveDates } },
            meta: { pachylabRevision: sha, pachylabBranch: productionTarget.branch },
            projectSettings: {
              framework: null,
              buildCommand: "npm run web:deploy",
              outputDirectory: "public",
              nodeVersion: "22.x",
            },
          },
        )
        for await (const event of events) {
          if (event.type === "error") throw new Error("Vercel staging failed.")
          if (event.type !== "created") continue
          const id = event.payload?.id
          if (!idPattern.test(id)) throw new Error("Missing deployment ID.")
          console.log("Staged " + id)
          const deadline = Date.now() + 8 * 60_000
          while (Date.now() < deadline) {
            const deployment = await lookup(id)
            if (deployment.readyState === "READY") return deployment
            if (["ERROR", "CANCELED"].includes(deployment.readyState))
              throw new Error("Production build did not succeed.")
            await delay(3000)
          }
          throw new Error("Production build did not become ready.")
        }
        throw new Error("No staged deployment was returned.")
      },
      promote: (id) => api("/v10/projects/" + projectId + "/promote/" + id, {}),
      rollback: async (id) => {
        await api("/v1/projects/" + projectId + "/rollback/" + id, {})
        for (let attempt = 0; attempt < 24; attempt++) {
          if ((await lookup(alias)).id === id) return
          await delay(3000)
        }
        throw new Error("Rollback not confirmed.")
      },
    })
    console.log("Verified production " + result.id + " at " + GITHUB_SHA)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch(() => {
    // Never emit arbitrary provider diagnostics containing credentials or environment values.
    console.error("Production release failed. Inspect the staged deployment and current alias.")
    process.exitCode = 1
  })
}
