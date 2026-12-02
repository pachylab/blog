import assert from "node:assert/strict"
import test from "node:test"
import { pagesOrigin, productionTarget } from "../tools/web/targets.mjs"
import { canonicalMetadata, probeBlog } from "../tools/web/verification/public-domain.mjs"

const sha = "a".repeat(40)
const url = productionTarget.blogOrigin + "/blog/"
const html = '<title>Pachylab Blog</title><link rel="canonical" href="' + url + '">'
const sitemap = "<urlset><url><loc>" + url + "</loc></url></urlset>"
const rss =
  "<rss><channel><link>" + url + "</link><item><guid>" + url + "</guid></item></channel></rss>"

test("both hosting paths use the official canonical URLs", () => {
  assert.ok(canonicalMetadata(html, sitemap, rss))
  assert.ok(!canonicalMetadata(html.replace(url, pagesOrigin + "/blog/"), sitemap, rss))
  assert.ok(!canonicalMetadata(html, sitemap.replace(url, pagesOrigin + "/blog/"), rss))
  assert.ok(!canonicalMetadata(html, sitemap, rss.replace(url, pagesOrigin + "/blog/")))
})

test("official host checks SHA, indexing and the separate administrator boundary", async () => {
  let indexing = true
  let enabled = false
  let revision = sha
  const request = async (input) => {
    const path = new URL(input).pathname
    if (path.endsWith("build-version.json")) return Response.json({ revision })
    if (path.endsWith("sitemap.xml")) return new Response(sitemap)
    if (path.endsWith("index.xml")) return new Response(rss)
    if (path === "/api/admin") {
      return Response.json(
        enabled ? { authorized: false } : { error: "설정된 관리자 주소에서 접속하세요." },
        { status: enabled ? 200 : 403 },
      )
    }
    return new Response(html, { headers: { "X-Robots-Tag": indexing ? "index" : "noindex" } })
  }
  const origin = productionTarget.blogOrigin
  assert.ok(await probeBlog(origin, sha, true, request))
  indexing = false
  assert.ok(!(await probeBlog(origin, sha, true, request)))
  assert.ok(await probeBlog(origin, sha, false, request))
  indexing = true
  enabled = true
  assert.ok(!(await probeBlog(origin, sha, true, request)))
  enabled = false
  revision = "b".repeat(40)
  assert.ok(!(await probeBlog(origin, sha, true, request)))
})
