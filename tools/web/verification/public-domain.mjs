import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { pagesOrigin, productionTarget } from "../targets.mjs"

const origins = [productionTarget.blogOrigin, productionTarget.legacyAdminOrigin, pagesOrigin]
const shaPattern = /^[a-f0-9]{40}$/

function officialLink(value) {
  try {
    const url = new URL(value)
    return (
      url.origin === productionTarget.blogOrigin &&
      (url.pathname === "/blog" || url.pathname.startsWith("/blog/"))
    )
  } catch {
    return false
  }
}

export function canonicalMetadata(html, sitemap, rss) {
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1]
  const links = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  const channel = rss.match(/<channel>[\s\S]*?<link>([^<]+)<\/link>/)?.[1]
  const guids = [...rss.matchAll(/<guid>([^<]+)<\/guid>/g)].map((match) => match[1])
  return (
    officialLink(canonical) &&
    ["/blog", "/blog/"].includes(new URL(canonical).pathname) &&
    links.length > 0 &&
    links.every(officialLink) &&
    officialLink(channel) &&
    guids.length > 0 &&
    guids.every(officialLink)
  )
}

export async function probeBlog(origin, sha, canonical, request = fetch) {
  if (!origins.includes(origin) || !shaPattern.test(sha)) return false
  try {
    const get = (path) =>
      request(origin + path, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      })
    const [marker, home] = await Promise.all([
      get("/blog/build-version.json?revision=" + sha),
      get("/blog/"),
    ])
    if (!marker.ok || (await marker.json()).revision !== sha || !home.ok) return false
    const html = await home.text()
    if (!html.includes("Pachylab Blog")) return false
    if (origin !== pagesOrigin) {
      const session = await get("/api/admin?action=session")
      const body = await session.json()
      if (
        !session.ok ||
        body.enabled !== true ||
        body.authorized !== false ||
        body.mode !== "production"
      )
        return false
      const login = await request(origin + "/api/admin?action=login", {
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      })
      const redirect = new URL(login.headers.get("location"))
      if (
        login.status !== 303 ||
        redirect.origin !== "https://github.com" ||
        redirect.pathname !== "/login/oauth/authorize" ||
        redirect.searchParams.get("redirect_uri") !== origin + "/api/admin" ||
        redirect.searchParams.get("code_challenge_method") !== "S256"
      ) {
        return false
      }
    }
    if (!canonical) return true
    const robots = home.headers.get("x-robots-tag") ?? ""
    if (origin === productionTarget.blogOrigin && /\bnoindex\b/i.test(robots)) return false
    if (origin === productionTarget.legacyAdminOrigin && !/\bnoindex\b/i.test(robots)) return false
    const [sitemap, rss] = await Promise.all([get("/blog/sitemap.xml"), get("/blog/index.xml")])
    return sitemap.ok && rss.ok && canonicalMetadata(html, await sitemap.text(), await rss.text())
  } catch {
    return false
  }
}

export async function verifyBlog(origin, sha, canonical, request = fetch, pause = delay) {
  for (let attempt = 0; attempt < 12; attempt++) {
    if (await probeBlog(origin, sha, canonical, request)) return true
    if (attempt < 11) await pause(3000)
  }
  return false
}

async function run() {
  const [mode, sha] = process.argv.slice(2)
  if (!["preflight", "release"].includes(mode) || !shaPattern.test(sha ?? "")) {
    throw new Error("Expected preflight or release and a complete revision.")
  }
  const results = await Promise.all(
    origins.map(async (origin) => {
      const ok = await verifyBlog(origin, sha, mode === "release")
      console.log(new URL(origin).hostname + ": " + (ok ? "PASS" : "FAIL"))
      return ok
    }),
  )
  if (!results.every(Boolean)) throw new Error("Public domain verification did not pass.")
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch(() => {
    console.error("Public domain verification failed.")
    process.exitCode = 1
  })
}
