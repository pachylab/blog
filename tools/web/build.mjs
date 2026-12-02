import { execFileSync } from "node:child_process"
import { build } from "esbuild"
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readArchiveDates } from "../content/archive-dates.mjs"
import { collectContent } from "../content/collect.mjs"
import { readCheckoutTemplates } from "../content/templates.mjs"
import { renderAdminPage } from "./admin-page.mjs"
import { deploymentTarget, pagesOrigin, productionTarget } from "./targets.mjs"

const pages = process.argv[2] === "--pages"
const production = process.env.VERCEL_ENV === "production"
const target = pages || production ? productionTarget : deploymentTarget(process.env)
if (!target || (production && process.env.VERCEL_GIT_COMMIT_REF !== productionTarget.branch))
  throw new Error("The CMS deployment target and Git branch do not match.")

let revision = pages ? process.env.GITHUB_SHA : process.env.VERCEL_GIT_COMMIT_SHA
if (target.mode === "preview" && process.env.PACHYLAB_PREVIEW_REVISION !== undefined) {
  const archivedRevision = process.env.PACHYLAB_PREVIEW_REVISION
  if (!/^[a-f0-9]{40}$/.test(archivedRevision) || (revision && revision !== archivedRevision)) {
    throw new Error("The Vercel Preview source SHA is invalid or conflicts with provider metadata.")
  }
  revision = archivedRevision
}
if (pages || !revision) {
  try {
    const checkout = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    if (revision && checkout !== revision)
      throw new Error("Checkout SHA does not match the Pages run.")
    revision = checkout
  } catch (error) {
    if (pages || process.env.VERCEL_ENV) throw error
    revision = "unversioned"
  }
}
if ((pages || process.env.VERCEL_ENV) && !/^[a-f0-9]{40}$/.test(revision)) {
  throw new Error("A Git commit SHA is required for deployment.")
}

const output = pages ? "public" : "public/blog"
const host = new URL(pages ? pagesOrigin : target.blogOrigin).host
const encodedDates = production
  ? process.env.PACHYLAB_PRODUCTION_GIT_DATES
  : process.env.PACHYLAB_PREVIEW_GIT_DATES
const archiveDates =
  !pages && encodedDates !== undefined ? readArchiveDates(encodedDates, revision) : undefined
const staging = await mkdtemp(join(tmpdir(), "pachylab-content-"))
try {
  const directory = join(staging, "input")
  const origins = join(staging, "manifest.json")
  const manifest =
    JSON.stringify(await collectContent({ output: directory, revision, archiveDates }), null, 2) +
    "\n"
  await writeFile(origins, manifest)
  await rm("public", { recursive: true, force: true })
  execFileSync(
    process.execPath,
    ["quartz/bootstrap-cli.mjs", "build", "--directory", directory, "--output", output],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        PACHYLAB_PREVIEW_BASE_URL: host + "/blog",
        PACHYLAB_CONTENT_ORIGIN_MANIFEST: origins,
      },
    },
  )
  await mkdir(".quartz-cache", { recursive: true })
  await writeFile(".quartz-cache/content-input-manifest.json", manifest)
} finally {
  await rm(staging, { recursive: true, force: true })
}
await writeFile(output + "/build-version.json", JSON.stringify({ revision }) + "\n")

if (!pages) {
  const robots = production
    ? `User-agent: *\nDisallow: /api/\nDisallow: /admin\nSitemap: ${target.blogOrigin}/blog/sitemap.xml\n`
    : "User-agent: *\nDisallow: /\n"
  await writeFile("public/robots.txt", robots)
  await cp(output + "/404.html", "public/404.html")
  await mkdir("public/admin", { recursive: true })
  await cp("tools/web/admin", "public/admin", { recursive: true, force: true })
  await cp("tools/web/admin-frame.html", "public/admin-frame.html")
  if (!production) {
    await writeFile(
      "public/admin-demo.html",
      renderAdminPage({ demo: true, templates: await readCheckoutTemplates() }),
    )
    await build({
      entryPoints: ["tools/web/demo-client.mjs"],
      outfile: "public/admin/demo.js",
      bundle: true,
      minify: true,
      platform: "browser",
      format: "esm",
      legalComments: "linked",
    })
  }
}
