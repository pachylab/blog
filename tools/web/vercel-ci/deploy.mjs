import { execFile as execFileCallback } from "node:child_process"
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { promisify, stripVTControlCharacters } from "node:util"
import { createArchiveDates } from "../../content/archive-dates.mjs"
import { previewTarget, repository, repositoryId } from "../targets.mjs"

const execFile = promisify(execFileCallback)
const projectId = "prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE"
const teamId = "team_cmRjT0RVd4OCy3A6wiAfkldA"
const team = "pachylab"
const alias = new URL(previewTarget.blogOrigin).hostname
const commitPattern = /^[a-f0-9]{40}$/

export function trustedPreview(deployment) {
  if (
    (deployment?.projectId ?? deployment?.project?.id) !== projectId ||
    ![null, "preview"].includes(deployment.target) ||
    deployment.readyState !== "READY" ||
    !/^dpl_[A-Za-z0-9]+$/.test(deployment.id) ||
    !/^pachylab-blog-preview-[a-z0-9-]+-pachylab\.vercel\.app$/.test(deployment.url)
  ) {
    throw new Error("Vercel did not identify a ready Preview deployment of pachylab-blog-preview.")
  }
  return deployment
}

export async function publishPreview({ sha, checkBranch, lookup, stage, checkSite, assign }) {
  if (!commitPattern.test(sha)) throw new Error("The workflow revision is not a full Git SHA.")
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
    throw new Error("The staged Vercel deployment does not match the checked GitHub revision.")
  }
  if (!(await checkSite(candidate.url, sha, false))) {
    throw new Error("The staged Preview does not serve the checked SHA and CMS endpoint.")
  }
  await checkBranch(sha)
  if ((await lookup(alias)).id !== previous.id) {
    throw new Error("The Preview alias changed during this run. Retry from the branch tip.")
  }
  try {
    await assign(candidate)
    if (!(await checkSite(alias, sha, true)) || (await lookup(alias)).id !== candidate.id) {
      throw new Error("The existing Preview address did not serve the checked deployment.")
    }
  } catch (error) {
    try {
      if ((await lookup(alias)).id === candidate.id) await assign(previous)
    } catch {
      throw new Error("Preview verification failed, and the previous alias could not be restored.")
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

function redactDiagnostic(value, secrets) {
  let text = stripVTControlCharacters(value ?? "").replace(/[^\S\n]+/g, " ")
  for (const secret of secrets.filter(Boolean)) {
    for (const form of [secret, encodeURIComponent(secret)]) {
      text = text.replaceAll(form, "[REDACTED]")
    }
  }
  return text
    .replace(/\b(Bearer|Basic)\s+[\w+/=.~-]+/gi, "$1 [REDACTED]")
    .replace(/\b(?:vcp|vct|vca|ghp|ghs|gho|ghu|ghr|github_pat)_[\w.-]+\b/g, "[REDACTED]")
    .replace(
      /(\b[\w.-]*(?:token|secret|password|credential|signature|api[_-]?key)\b["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s&,;]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/((?:^|\n)\s*(?:set-)?cookie\s*:)[^\n]*/gi, "$1 [REDACTED]")
    .replace(/[\p{Cc}\p{Cf}]/gu, (char) => (char === "\n" ? char : " "))
    .trim()
}

export function cliAccountUnavailable(error) {
  const text = stripVTControlCharacters([error.stderr, error.stdout].filter(Boolean).join("\n"))
  return /Not able to load user because of unexpected error: User not found\.?\s*\(404\)/i.test(
    text,
  )
}

function cliFailureType(reason, diagnostic, error) {
  if (cliAccountUnavailable(error)) return "account-lookup"
  if (reason) return reason
  if (
    /unknown (?:option|argument|flag)|unexpected (?:argument|flag)|unrecognized option/i.test(
      diagnostic,
    )
  )
    return "invalid-arguments"
  if (/\b401\b|invalid (?:access )?token|not authenticated|not logged in/i.test(diagnostic))
    return "authentication"
  if (/\b403\b|forbidden|permission denied|insufficient (?:permissions|scope)/i.test(diagnostic))
    return "authorization"
  if (/fetch failed|network|timed out|ECONNRESET|ENOTFOUND/i.test(diagnostic)) return "network"
  return typeof error.code === "string" || error.signal ? "process" : "cli"
}

export function describeCliFailure(action, error, secrets = []) {
  let data
  try {
    data = JSON.parse(error.stdout ?? "")
  } catch {
    // Non-JSON stdout is only needed when the CLI wrote nothing to stderr.
  }
  const reason = [data?.reason, data?.code, data?.error?.code].find(
    (value) => typeof value === "string" && /^[\w-]{1,80}$/.test(value),
  )
  const details = redactDiagnostic(
    [data?.message, data?.error?.message, data?.hint]
      .filter((value) => typeof value === "string")
      .join("\n"),
    secrets,
  )
  const stderr = redactDiagnostic(error.stderr, secrets)
  const fallback = stderr || details ? "" : redactDiagnostic(error.stdout, secrets)
  const diagnostic = [reason, details, stderr, fallback].filter(Boolean).join("\n")
  const type = redactDiagnostic(cliFailureType(reason, diagnostic, error), secrets)
  const status = Number.isInteger(error.code)
    ? "exit " + error.code
    : error.signal
      ? "signal " + error.signal
      : typeof error.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
        ? error.code
        : "no exit code"
  const sections = [
    "Vercel CLI " + action + " failed (" + status + ", type: " + type + ").",
    ...(stderr ? ["stderr:", stderr.slice(-4000)] : []),
    ...(details || fallback ? ["CLI details:", (details || fallback).slice(-2000)] : []),
  ]
  return sections.join("\n").replace(/\n/g, "\n  | ")
}

function apiFailure(action, error, secrets) {
  const details = redactDiagnostic(
    [Number.isInteger(error?.status) && "HTTP " + error.status, error?.code, error?.message]
      .filter((value) => typeof value === "string")
      .join(": "),
    secrets,
  )
  return new Error(
    (action + (details ? ": " + details.slice(0, 600) : " failed.")).replace(/\n/g, "\n  | "),
  )
}

async function stageWithProjectApi({ source, sha, archiveDates, token, lookup, secrets }) {
  const [{ createDeployment }, { getTransformedRoutes }] = await Promise.all([
    import("@vercel/client"),
    import("@vercel/routing-utils"),
  ])
  const config = JSON.parse(await readFile(join(source, "vercel.json"), "utf8"))
  const { routes, error } = getTransformedRoutes(config)
  if (error) throw apiFailure("Vercel routing configuration", error, secrets)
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
    if (event.type === "error") throw apiFailure("Vercel Preview creation", event.payload, secrets)
    if (event.type !== "created") continue
    const id = event.payload?.id
    if (!/^dpl_[A-Za-z0-9]+$/.test(id)) throw new Error("Vercel did not return a deployment ID.")
    console.log("Created Vercel Preview " + id + " through the Deployments API.")
    const deadline = Date.now() + 8 * 60_000
    while (Date.now() < deadline) {
      const deployment = await lookup(id)
      if (deployment.readyState === "READY") return deployment
      if (["ERROR", "CANCELED"].includes(deployment.readyState)) {
        throw apiFailure(
          "Vercel Preview " + deployment.readyState.toLowerCase(),
          {
            code: deployment.errorCode,
            message: deployment.errorMessage,
          },
          secrets,
        )
      }
      await delay(3000)
    }
    throw new Error("The Vercel Preview build did not become ready within eight minutes.")
  }
  throw new Error("The Vercel Deployments API did not report a created deployment.")
}

async function run() {
  const { VERCEL_TOKEN, GH_TOKEN, GITHUB_SHA } = process.env
  const secrets = [VERCEL_TOKEN, GH_TOKEN]
  if (!environmentValid(process.env) || !VERCEL_TOKEN || !GH_TOKEN) {
    throw new Error("The deploy job must be an authenticated push run for pachylab/blog codex/mvp.")
  }
  const checkout = await execFile("git", ["rev-parse", "HEAD"])
  if (checkout.stdout.trim() !== GITHUB_SHA) {
    throw new Error("The checkout does not match the commit verified by this run.")
  }

  const scratch = await mkdtemp(join(tmpdir(), "pachylab-preview-"))
  try {
    const source = join(scratch, "source")
    const config = join(scratch, "cli")
    await Promise.all([mkdir(source), mkdir(config)])
    const bin = fileURLToPath(new URL("./node_modules/.bin/vercel", import.meta.url))
    const cli = async (args) => {
      const env = { ...process.env, VERCEL_ORG_ID: teamId, VERCEL_PROJECT_ID: projectId }
      delete env.GH_TOKEN
      try {
        return (
          await execFile(
            bin,
            [...args, "--scope", team, "--global-config", config, "--non-interactive"],
            { cwd: source, env, maxBuffer: 8 * 1024 * 1024 },
          )
        ).stdout.trim()
      } catch (error) {
        const failure = new Error(describeCliFailure(args.slice(0, 2).join(" "), error, secrets))
        if (cliAccountUnavailable(error)) failure.code = "VERCEL_CLI_USER_NOT_FOUND"
        throw failure
      }
    }
    async function vercelRequest(path, data) {
      const response = await fetch("https://api.vercel.com" + path + "?teamId=" + teamId, {
        method: data ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + VERCEL_TOKEN,
          ...(data && { "Content-Type": "application/json" }),
        },
        ...(data && { body: JSON.stringify(data) }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok)
        throw apiFailure(
          "Vercel project API request",
          { ...body?.error, status: response.status },
          secrets,
        )
      return body
    }
    const lookup = (host) => vercelRequest("/v13/deployments/" + encodeURIComponent(host))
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
        throw new Error("GitHub did not confirm this revision as the current codex/mvp tip.")
      }
    }

    let useProjectApi = false
    const deployment = await publishPreview({
      sha: GITHUB_SHA,
      checkBranch,
      lookup,
      checkSite,
      async stage(sha) {
        const archiveDates = await createArchiveDates(sha)
        secrets.push(archiveDates)
        const archive = join(scratch, "source.tar")
        await execFile("git", ["archive", "--format=tar", "--output=" + archive, sha])
        await execFile("tar", ["-xf", archive, "-C", source])
        let output
        try {
          output = await cli([
            "deploy",
            ".",
            "--project",
            projectId,
            "--environment",
            "preview",
            "--yes",
            "--build-env",
            "PACHYLAB_PREVIEW_REVISION=" + sha,
            "--build-env",
            "PACHYLAB_PREVIEW_GIT_DATES=" + archiveDates,
            "--meta",
            "pachylabRevision=" + sha,
            "--meta",
            "pachylabBranch=" + previewTarget.branch,
          ])
        } catch (error) {
          if (error.code !== "VERCEL_CLI_USER_NOT_FOUND") throw error
          console.warn(error.message)
          console.log(
            "Retrying the project-scoped Preview deploy through the Vercel Deployments API.",
          )
          useProjectApi = true
          return stageWithProjectApi({
            source,
            sha,
            archiveDates,
            token: VERCEL_TOKEN,
            lookup,
            secrets,
          })
        }
        const url = output
          .split(/\r?\n/)
          .reverse()
          .find((line) =>
            /^https:\/\/pachylab-blog-preview-[a-z0-9-]+-pachylab\.vercel\.app$/.test(line.trim()),
          )
        if (!url) throw new Error("Vercel did not return the expected Preview URL.")
        return lookup(new URL(url.trim()).hostname)
      },
      assign: (candidate) =>
        useProjectApi
          ? vercelRequest("/v2/deployments/" + trustedPreview(candidate).id + "/aliases", { alias })
          : cli(["alias", "set", candidate.url, alias]),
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
    console.error(redactDiagnostic(error.message, [process.env.VERCEL_TOKEN, process.env.GH_TOKEN]))
    process.exitCode = 1
  })
}
