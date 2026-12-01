import { execFile as execFileCallback } from "node:child_process"
import { mkdtemp, mkdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { promisify, stripVTControlCharacters } from "node:util"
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
      const marker = await request(origin + "/blog/build-version.json?revision=" + sha, options)
      if (marker.ok && (await marker.json()).revision === sha) {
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
  const type = reason
    ? redactDiagnostic(reason, secrets)
    : /unknown (?:option|argument|flag)|unexpected (?:argument|flag)|unrecognized option/i.test(
          diagnostic,
        )
      ? "invalid-arguments"
      : /\b401\b|invalid (?:access )?token|not authenticated|not logged in/i.test(diagnostic)
        ? "authentication"
        : /\b403\b|forbidden|permission denied|insufficient (?:permissions|scope)/i.test(diagnostic)
          ? "authorization"
          : /fetch failed|network|timed out|ECONNRESET|ENOTFOUND/i.test(diagnostic)
            ? "network"
            : typeof error.code === "string" || error.signal
              ? "process"
              : "cli"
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

async function run() {
  const { VERCEL_TOKEN, GH_TOKEN, GITHUB_SHA } = process.env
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
        throw new Error(
          describeCliFailure(args.slice(0, 2).join(" "), error, [VERCEL_TOKEN, GH_TOKEN]),
        )
      }
    }
    async function lookup(host) {
      const response = await fetch(
        "https://api.vercel.com/v13/deployments/" + encodeURIComponent(host) + "?teamId=" + teamId,
        {
          headers: { Authorization: "Bearer " + VERCEL_TOKEN },
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        },
      )
      if (!response.ok)
        throw new Error("Vercel deployment lookup returned HTTP " + response.status + ".")
      return response.json()
    }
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

    const deployment = await publishPreview({
      sha: GITHUB_SHA,
      checkBranch,
      lookup,
      checkSite,
      async stage(sha) {
        const archive = join(scratch, "source.tar")
        await execFile("git", ["archive", "--format=tar", "--output=" + archive, sha])
        await execFile("tar", ["-xf", archive, "-C", source])
        const output = await cli([
          "deploy",
          ".",
          "--project",
          projectId,
          "--environment",
          "preview",
          "--yes",
          "--build-env",
          "PACHYLAB_PREVIEW_REVISION=" + sha,
          "--meta",
          "pachylabRevision=" + sha,
          "--meta",
          "pachylabBranch=" + previewTarget.branch,
        ])
        const url = output
          .split(/\r?\n/)
          .reverse()
          .find((line) =>
            /^https:\/\/pachylab-blog-preview-[a-z0-9-]+-pachylab\.vercel\.app$/.test(line.trim()),
          )
        if (!url) throw new Error("Vercel did not return the expected Preview URL.")
        return lookup(new URL(url.trim()).hostname)
      },
      assign: (candidate) => cli(["alias", "set", candidate.url, alias]),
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
    console.error(error.message)
    process.exitCode = 1
  })
}
