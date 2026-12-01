import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium } from "playwright"

const title = "C++ x[0] <em>문법</em>"
const content = "C++ x[0] 예제에서 <kbd>키</kbd> 표기를 사용합니다."
const tags = ["cpp", "literal<tag>"]
const slug = "research/compiler"
const compiled = await build({
  entryPoints: [
    fileURLToPath(new URL("../../../quartz/components/scripts/search.inline.ts", import.meta.url)),
  ],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
})
const browser = await chromium.launch({ executablePath: process.env.PACHYLAB_CHROMIUM })
try {
  const origin = "http://localhost"
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    assert.equal(url.origin, origin)
    if (url.pathname === "/blog/") {
      return route.fulfill({
        contentType: "text/html",
        body: '<div class="search"><button class="search-button">검색</button><div class="search-container"><input class="search-bar"><div class="search-layout" data-preview="true"></div></div></div>',
      })
    }
    assert.equal(url.pathname, "/blog/" + slug)
    return route.fulfill({
      contentType: "text/html",
      body: '<article class="popover-hint"><p><strong>C++</strong>에 쓰인 <code>x[0]</code>과 &lt;em&gt;을 <i>비교</i>합니다.</p></article>',
    })
  })
  await page.addInitScript(
    (index) => {
      window.fetchData = Promise.resolve(index)
      window.addCleanup = () => {}
    },
    { [slug]: { title, content, tags, slug } },
  )
  await page.goto(origin + "/blog/")
  await page.addScriptTag({ content: compiled.outputFiles[0].text })
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent("nav", { detail: { url: "index" } })),
  )
  await page.locator(".search-button").click()
  const bar = page.locator(".search-bar")
  const card = page.locator(".result-card")
  const preview = page.locator(".preview-inner")

  for (const [query, literal, parent] of [
    ["C++", "C++", "strong"],
    ["x[0]", "x[0]", "code"],
    ["#cpp C++", "C++", "strong"],
  ]) {
    await bar.fill(query)
    await preview
      .locator(parent + " > .highlight")
      .getByText(literal, { exact: true })
      .waitFor()
    assert.equal(await card.locator(".card-title").textContent(), title)
    assert.equal(await card.locator(".card-description").textContent(), content)
    assert.deepEqual(await card.locator(".card-title .highlight").allTextContents(), [literal])
    assert.deepEqual(await card.locator(".card-description .highlight").allTextContents(), [
      literal,
    ])
    assert.equal(await card.locator("em,kbd").count(), 0)
    assert.equal(await preview.locator("i").textContent(), "비교")
  }

  await bar.fill("#literal")
  await card.locator(".match-tag").waitFor()
  assert.equal(await card.locator(".match-tag").textContent(), "#literal<tag>")
  assert.equal(await card.locator(".card-title").textContent(), title)
  assert.equal(await card.locator("em,kbd,tag").count(), 0)
  await bar.fill("C++")
  await card.waitFor()
  await bar.focus()
  await page.keyboard.press("Tab")
  assert.ok(await card.evaluate((element) => element === document.activeElement))
  await page.keyboard.press("Shift+Tab")
  assert.ok(await bar.evaluate((element) => element === document.activeElement))
  await page.keyboard.press("Shift+Tab")
  assert.ok(await card.evaluate((element) => element === document.activeElement))
  await page.keyboard.press("Tab")
  assert.ok(await bar.evaluate((element) => element === document.activeElement))
  await bar.fill("unmatched")
  await card.locator("h3").getByText("검색 결과가 없습니다.").waitFor()
  assert.equal(await preview.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    "Search browser passed: literal punctuation, inert title/snippet/tag text, filtered search and formatted preview.",
  )
} finally {
  await browser.close()
}
