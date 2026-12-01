import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { glob, mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { chromium } from "playwright"
import { isCategoryVisible, registry } from "../../content/registry.mjs"
import { verifyDemo } from "./demo.mjs"

const [origin, revision, evidence] = process.argv.slice(2)
assert.equal(new URL(origin).origin, origin)
assert.match(revision, /^[a-f0-9]{40}$/)
await mkdir(evidence, { recursive: true })

const marker = async () => {
  const response = await fetch(origin + "/blog/build-version.json?verification=" + revision, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  })
  return response.ok && (await response.json()).revision === revision
}

let matched = false
for (let attempt = 0; attempt < 36; attempt++) {
  matched = await marker().catch(() => false)
  if (matched) break
  await new Promise((resolve) => setTimeout(resolve, 5_000))
}
assert.ok(matched, "The hosted preview has not served this Git revision")

const browser = await chromium.launch({ headless: true })
const report = {
  origin,
  revision,
  chromium: browser.version(),
  checks: {},
  failures: [],
  pageErrors: [],
  consoleErrors: [],
}
const observe = (page) => {
  page.on("requestfailed", (request) =>
    report.failures.push([request.resourceType(), request.url(), request.failure()?.errorText]),
  )
  page.on("pageerror", (error) => report.pageErrors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") report.consoleErrors.push(message.text())
  })
}
const shot = (page, name) => page.screenshot({ path: path.join(evidence, name + ".png") })

const waitForBlogIndex = (page) =>
  page.evaluate(async () => {
    // Quartz loads its search and explorer index independently of the page load event.
    await fetchData
  })

async function openBlog(page, url) {
  const response = await page.goto(url)
  assert.equal(response?.status(), 200, url)
  await waitForBlogIndex(page)
  return response
}

try {
  const production = await fetch("https://pachylab.github.io/blog/", {
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  report.checks.productionHttp = production?.status ?? null
  if (production?.ok)
    report.checks.productionPage = (await production.text()).includes("Pachylab Blog")
  report.checks.productionRoutes = {}
  for (const route of ["about", "wiki/"]) {
    const response = await fetch("https://pachylab.github.io/blog/" + route, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null)
    report.checks.productionRoutes[route] = response?.status ?? null
  }
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  observe(desktop)
  const home = await openBlog(desktop, origin + "/blog/")
  assert.match(await home.headerValue("x-robots-tag"), /noindex/i)
  const embed = await browser.newPage()
  const previewShell = "https://preview-shell.invalid/"
  await embed.route(previewShell, (route) =>
    route.fulfill({ contentType: "text/html", body: `<iframe src="${origin}/blog/"></iframe>` }),
  )
  await embed.goto(previewShell)
  await embed.frameLocator("iframe").getByRole("heading", { name: "최근 게시글" }).waitFor()
  await embed.close()
  report.checks.embeddedBlogPreview = true
  assert.equal(await desktop.title(), "Pachylab Blog")
  assert.equal(await desktop.locator(".page-title").evaluate((element) => element.tagName), "DIV")
  assert.equal(await desktop.locator("main#quartz-main").count(), 1)
  const skipLink = desktop.getByRole("link", { name: "본문으로 건너뛰기" })
  assert.equal(await skipLink.getAttribute("href"), "#quartz-main")
  await skipLink.focus()
  assert.ok(await skipLink.isVisible())
  await desktop.getByRole("heading", { name: "최근 게시글" }).waitFor()
  const domains = desktop.locator(".research-domains")
  const visibleCategories = registry.categories.filter(
    (category) => category.nav && isCategoryVisible(registry, category),
  )
  const roots = visibleCategories.filter((category) => !category.parentId)
  for (const category of roots) {
    const link = domains
      .getByRole("link")
      .filter({ has: desktop.getByText(category.name, { exact: true }) })
    const url = new URL(await link.getAttribute("href"), origin + "/blog/")
    assert.equal(url.pathname, "/blog/" + category.urlPath + "/")
  }
  const flatHome = await desktop.evaluate(() => {
    const intro = getComputedStyle(document.querySelector(".research-intro"))
    const card = getComputedStyle(document.querySelector(".research-card"))
    return {
      introBackground: intro.backgroundColor,
      introRadius: intro.borderRadius,
      introTopBorder: intro.borderTopWidth,
      cardBackground: card.backgroundColor,
      cardRadius: card.borderRadius,
      cardTopBorder: card.borderTopWidth,
    }
  })
  assert.deepEqual(flatHome, {
    introBackground: "rgba(0, 0, 0, 0)",
    introRadius: "0px",
    introTopBorder: "0px",
    cardBackground: "rgba(0, 0, 0, 0)",
    cardRadius: "0px",
    cardTopBorder: "0px",
  })
  await desktop.locator(".darkmode").click()
  assert.equal(await desktop.locator("html").getAttribute("saved-theme"), "dark")
  await desktop.locator(".darkmode").click()
  if (roots.length) {
    await desktop
      .locator(".explorer-content")
      .getByRole("link", { name: roots[0].name, exact: true })
      .first()
      .waitFor()
  }
  const folderToggle = desktop.locator(".folder-toggle").first()
  await folderToggle.waitFor()
  assert.ok(await folderToggle.getAttribute("aria-controls"))
  assert.match(await folderToggle.getAttribute("aria-label"), /하위 문서/)
  const folderWasExpanded = await folderToggle.getAttribute("aria-expanded")
  await folderToggle.focus()
  await folderToggle.press("Enter")
  assert.notEqual(await folderToggle.getAttribute("aria-expanded"), folderWasExpanded)
  await folderToggle.press("Enter")
  await shot(desktop, "blog-home")
  const searchButton = desktop.locator(".search-button")
  await searchButton.click()
  assert.equal(await searchButton.getAttribute("aria-expanded"), "true")
  const searchDialog = desktop.getByRole("dialog", { name: "검색어를 입력하세요" })
  await searchDialog.waitFor()
  assert.equal(await searchDialog.getAttribute("aria-modal"), "true")
  assert.equal(await searchDialog.getAttribute("aria-hidden"), "false")
  const index = await desktop.evaluate(async () => await fetchData)
  const indexedArticles = Object.keys(index).filter(
    (slug) => slug !== "index" && !slug.endsWith("/index"),
  )
  const detailSlug = indexedArticles.find((slug) => slug.includes("/")) ?? indexedArticles[0]
  assert.ok(detailSlug, "The public search index must contain an existing article")
  const detailName = index[detailSlug].title
  await desktop.locator(".search-bar").fill(detailName)
  const selector = await desktop.evaluate((slug) => ".result-card#" + CSS.escape(slug), detailSlug)
  await desktop.locator(selector).waitFor()
  await desktop.locator(".search-bar").focus()
  await desktop.keyboard.press("Tab")
  assert.ok(
    await desktop
      .locator(".result-card")
      .first()
      .evaluate((element) => element === document.activeElement),
  )
  await desktop.locator(selector).click()
  await desktop.getByRole("heading", { name: detailName, exact: true }).first().waitFor()
  await shot(desktop, "blog-detail")
  for (const category of roots) {
    await openBlog(desktop, origin + "/blog/" + category.urlPath + "/")
    await desktop.getByRole("heading", { name: category.name, exact: true }).first().waitFor()
  }
  const sitemap = await desktop.request.get(origin + "/blog/sitemap.xml")
  assert.ok(sitemap.ok())
  const links = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (match) => match[1],
  )
  assert.ok(links.length >= 18)
  const attachments = new Map()
  for await (const file of glob("content/**/media/**/*")) {
    if (!/^[0-9a-f]{32}\.(png|jpg|gif|webp)$/.test(path.basename(file))) continue
    attachments.set(
      path.basename(file),
      createHash("sha256")
        .update(await readFile(file))
        .digest("hex"),
    )
  }
  report.checks.publishedImages = []
  for (const link of links) {
    assert.equal(new URL(link).origin, origin)
    const pageResponse = await desktop.request.get(link)
    assert.equal(pageResponse.status(), 200, link)
    const html = await pageResponse.text()
    assert.match(html, /<main id="quartz-main" class="center">/)
    await openBlog(desktop, link)
    assert.ok(await desktop.title())
    assert.equal(await desktop.locator("h1").count(), 1, link)
    assert.equal(await desktop.locator("main#quartz-main").count(), 1, link)
    assert.ok(
      await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      link,
    )
    assert.equal(await desktop.locator('link[rel="canonical"]').getAttribute("href"), link)
    assert.equal(await desktop.locator('meta[property="og:url"]').getAttribute("content"), link)
    assert.equal(await desktop.locator('meta[name="twitter:url"]').getAttribute("content"), link)
    assert.equal(
      await desktop.locator('meta[name="twitter:domain"]').getAttribute("content"),
      new URL(origin).hostname,
    )
    assert.match(
      await desktop.locator('meta[property="og:image:type"]').getAttribute("content"),
      /^image\/[a-z0-9+.-]+$/i,
    )
    assert.ok(await desktop.locator('meta[property="og:site_name"]').getAttribute("content"))
    if (!html.includes("/media/")) continue
    for (const image of await desktop.locator("article img[src]").all()) {
      const address = await image.evaluate((element) => element.src)
      const url = new URL(address)
      const name = url.pathname.split("/").at(-1)
      if (url.origin !== origin || !attachments.has(name)) continue
      const response = await desktop.request.get(address)
      assert.equal(response.status(), 200, address)
      assert.match(response.headers()["content-type"], /^image\//)
      const sha256 = createHash("sha256")
        .update(await response.body())
        .digest("hex")
      assert.equal(sha256, attachments.get(name), address)
      await image.scrollIntoViewIfNeeded()
      assert.ok(
        await image.evaluate(async (element) => {
          await element.decode()
          return element.naturalWidth > 0
        }),
      )
      report.checks.publishedImages.push({ article: link, image: address, sha256 })
    }
  }
  const icon = await desktop.request.get(origin + "/blog/static/icon.png")
  assert.equal(icon.status(), 200)
  assert.match(icon.headers()["content-type"], /image\/png/)
  const style = await desktop.request.get(origin + "/blog/static/katex/katex.min.css")
  assert.match(await style.text(), /@font-face/)
  assert.equal(
    (
      await desktop.request.get(origin + "/blog/static/katex/fonts/KaTeX_Main-Regular.woff2")
    ).status(),
    200,
  )
  const missing = await desktop.request.get(origin + "/blog/does-not-exist")
  assert.equal(missing.status(), 404)
  assert.match(missing.headers()["content-type"], /text\/html/)
  assert.match(await missing.text(), /<main id="quartz-main" class="center">/)
  report.checks.blog = {
    home: true,
    search: true,
    categories: true,
    liveSitemapRoutes: links.length,
    noindex: true,
    imageAsset: true,
    katexCssAndFont: true,
    darkMode: true,
    flatHomepage: true,
    mainLandmarkAndSkipLink: true,
    canonicalAndSocialMetadata: true,
    renderedAllSitemapRoutes: true,
  }

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  observe(mobile)
  await openBlog(mobile, origin + "/blog/")
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await mobile.locator(".mobile-explorer").click()
  await mobile
    .locator(".explorer-content")
    .getByRole("link", { name: "About", exact: true })
    .first()
    .click()
  await mobile.getByRole("heading", { name: "About", exact: true }).first().waitFor()
  await waitForBlogIndex(mobile)
  await shot(mobile, "blog-mobile")
  for (const link of links) {
    await openBlog(mobile, link)
    assert.equal(await mobile.locator("h1").count(), 1, link)
    assert.equal(await mobile.locator("main#quartz-main").count(), 1, link)
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), link)
  }
  report.checks.mobile = true

  const admin = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  observe(admin)
  const adminResponse = await admin.goto(origin + "/api/admin")
  assert.equal(adminResponse?.status(), 200)
  assert.match(await adminResponse.headerValue("content-security-policy"), /frame-ancestors 'none'/)
  await admin.getByRole("heading", { name: "관리자 로그인" }).waitFor()
  const session = await admin.request.get(origin + "/api/admin?action=session")
  assert.equal(session.status(), 200)
  const info = await session.json()
  assert.equal(info.authorized, false)
  await admin.waitForFunction(
    () => !document.querySelector("#notice")?.textContent.includes("확인하는 중"),
  )
  await shot(admin, "admin-login")
  const denied = await admin.request.post(origin + "/api/admin?action=publish", {
    headers: { Origin: origin },
    data: {},
  })
  assert.equal(denied.status(), info.enabled ? 401 : 503)
  report.checks.admin = { https: true, session: info, unauthenticatedWriteHttp: denied.status() }
  if (info.enabled) {
    const start = await admin.request.get(origin + "/api/admin?action=login", { maxRedirects: 0 })
    assert.equal(start.status(), 303)
    const authorize = new URL(start.headers().location)
    assert.equal(authorize.origin, "https://github.com")
    assert.equal(authorize.searchParams.get("redirect_uri"), origin + "/api/admin")
    report.checks.admin.callback = origin + "/api/admin"
    const refusal = new URL("/api/admin", origin)
    refusal.searchParams.set("error", "access_denied")
    refusal.searchParams.set("state", authorize.searchParams.get("state"))
    const returned = await admin.goto(refusal.href)
    assert.equal(returned?.status(), 200)
    assert.equal(new URL(admin.url()).search, "?login_error=cancelled")
    await admin.getByRole("status").filter({ hasText: "GitHub 로그인이 취소되었습니다." }).waitFor()
    await admin.getByRole("link", { name: "GitHub로 로그인" }).waitFor()
    report.checks.admin.cancellationReturnsToLogin = true

    // Cancellation stops before the token endpoint. A fresh flow with an unissued
    // code exercises its failure response without authenticating a GitHub user.
    const fresh = await admin.request.get(origin + "/api/admin?action=login", { maxRedirects: 0 })
    assert.equal(fresh.status(), 303)
    const state = new URL(fresh.headers().location).searchParams.get("state")
    assert.ok(state)
    const rejected = await admin.request.get(origin + "/api/admin", {
      params: { state, code: "unissued-preview-verification-code" },
      maxRedirects: 0,
    })
    assert.equal(rejected.status(), 303)
    const reason = new URL(rejected.headers().location, origin).searchParams.get("login_error")
    const exchangeReasons = ["code", "credentials", "callback", "email", "upstream", "exchange"]
    assert.ok(exchangeReasons.includes(reason), "Expected a safe code exchange failure")
    report.checks.admin.unissuedCodeResult = reason
    const afterRejection = await admin.request.get(origin + "/api/admin?action=session")
    assert.equal((await afterRejection.json()).authorized, false)
    await admin.goto(origin + "/api/admin?login_error=installation")
    const settings = admin.getByRole("link", { name: "GitHub App 설치 설정" })
    await settings.waitFor()
    assert.equal(await settings.getAttribute("href"), "https://github.com/settings/installations")
    report.checks.admin.installationHelp = true
  }
  const demo = await browser.newPage({ viewport: { width: 2048, height: 1042 } })
  observe(demo)
  await verifyDemo(demo, origin, evidence)
  const demoMobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  observe(demoMobile)
  await verifyDemo(demoMobile, origin, evidence, { mobile: true })
  report.checks.demo = {
    desktopAndMobile: true,
    liveMarkdownTableCodeMathMermaid: true,
    localImagesByPickerDropPaste: true,
    draftRecovery: true,
    tabLocalTemplateEditAndInsert: true,
    repositoryRequests: 0,
  }
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.failures, [])
  assert.deepEqual(report.consoleErrors, [])
  if (report.checks.admin.unissuedCodeResult) {
    assert.equal(report.checks.admin.unissuedCodeResult, "code", "GitHub Preview exchange check")
  }
} catch (error) {
  report.error = error.message
  throw error
} finally {
  await browser.close()
  await writeFile(
    path.join(evidence, "remote-browser.json"),
    JSON.stringify(report, null, 2) + "\n",
  )
  console.log(JSON.stringify(report))
}
