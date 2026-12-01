import { execFileSync } from "node:child_process"
import { build } from "esbuild"
import { cp, mkdir, writeFile } from "node:fs/promises"
import { renderAdminPage } from "./admin-page.mjs"

const configuredOrigin = process.env.PACHYLAB_WEB_ORIGIN
const host =
  process.env.VERCEL_BRANCH_URL ?? "pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app"
const origin = new URL(configuredOrigin ?? "https://" + host)
if (
  origin.protocol !== "https:" ||
  origin.username ||
  origin.password ||
  origin.pathname !== "/" ||
  origin.search ||
  origin.hash
)
  throw new Error("PACHYLAB_WEB_ORIGIN must be an HTTPS origin")

let revision = process.env.VERCEL_GIT_COMMIT_SHA
if (!revision) {
  try {
    revision = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    revision = "unversioned"
  }
}
execFileSync(process.execPath, ["quartz/bootstrap-cli.mjs", "build", "--output", "public/blog"], {
  stdio: "inherit",
  env: { ...process.env, PACHYLAB_PREVIEW_BASE_URL: origin.host + "/blog" },
})
await writeFile("public/robots.txt", "User-agent: *\nDisallow: /\n")
await writeFile("public/blog/build-version.json", JSON.stringify({ revision }) + "\n")
await mkdir("public/admin", { recursive: true })
await cp("tools/web/admin", "public/admin", { recursive: true, force: true })
await cp("tools/web/admin-frame.html", "public/admin-frame.html")
await writeFile("public/admin-demo.html", renderAdminPage({ demo: true }))
await build({
  entryPoints: ["tools/web/demo-client.mjs"],
  outfile: "public/admin/demo.js",
  bundle: true,
  minify: true,
  platform: "browser",
  format: "esm",
  legalComments: "linked",
})
