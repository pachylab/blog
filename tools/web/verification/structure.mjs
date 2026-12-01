import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import path from "node:path"

export async function verifyStructure(page, { file, target, evidence, countRefUpdates }) {
  const origin = new URL(page.url()).origin
  const id = "browser-lab"
  const label = "실험실 기록"
  const select = (key, value) => page.locator("#structure-" + key).selectOption(value)
  const fill = (key, value) => page.locator("#structure-" + key).fill(value)
  const review = page.locator("#structure-form").getByRole("button", { name: "변경 검토" })
  const registry = async () => {
    const result = await page.request.get(origin + "/api/admin?action=registry")
    assert.equal(result.status(), 200)
    return (await result.json()).registry
  }
  const note = async (documentPath = file) => {
    const result = await page.request.get(
      origin + "/api/admin?" + new URLSearchParams({ action: "note", path: documentPath }),
    )
    assert.equal(result.status(), 200)
    return result.json()
  }
  const row = async (kind, key) => (await registry())[kind].find((item) => item.id === key)

  async function apply(trigger, action = "registry") {
    const response = page.waitForResponse(
      (r) => {
        const url = new URL(r.url())
        return (
          url.origin === origin &&
          url.pathname === "/api/admin" &&
          url.searchParams.get("action") === action &&
          r.request().method() === "POST" &&
          !r.request().postDataJSON().dryRun
        )
      },
      { timeout: 6000 },
    )
    page.once("dialog", (dialog) => dialog.accept())
    const [, result] = await Promise.all([trigger(), response])
    assert.equal(result.status(), 200)
    const change = await result.json()
    assert.match(change.sha, /^[0-9a-f]{40}$/)
    await page
      .getByText(new RegExp(change.sha.slice(0, 12)))
      .first()
      .waitFor()
    return result.request().postDataJSON()
  }

  async function expectConflict(trigger, message) {
    const pending = page.waitForResponse(
      (r) =>
        new URL(r.url()).searchParams.get("action") === "registry" &&
        r.request().method() === "POST",
    )
    await trigger()
    assert.equal((await pending).status(), 409)
    await page.locator("#status").filter({ hasText: message }).waitFor()
  }

  await page.locator("#query").fill("")
  await page.locator("#filter-category").selectOption("all")
  await page.locator("#notes button").filter({ hasText: "글 제목" }).waitFor()
  await page.locator("#structure-panel > summary").press("Enter")
  await select("kind", "source")
  await fill("id", "lab-source")
  await fill("name", "실험 자료")
  await fill("path", "content/browser-archive")
  await fill("url", "research-archive")
  await apply(() => review.press("Enter"))
  assert.equal((await row("sources", "lab-source")).urlPrefix, "research-archive")

  await fill("name", "검증된 자료")
  await fill("order", "40")
  await page.locator("#structure-enabled").uncheck()
  await select("access", "read")
  await apply(() => review.click())
  const savedSource = await row("sources", "lab-source")
  assert.equal(savedSource.enabled, false)
  assert.equal(savedSource.access, "read")
  assert.equal(savedSource.name, "검증된 자료")
  assert.equal(savedSource.root, "content/browser-archive")
  assert.equal(savedSource.urlPrefix, "research-archive")
  await apply(() => page.locator("#structure-up").press("Enter"))
  assert.ok((await row("sources", "lab-source")).order < (await row("sources", "blog")).order)
  await page.locator("#structure-enabled").check()
  await select("access", "edit")
  await apply(() => review.press("Enter"))

  await select("kind", "category")
  await fill("id", id)
  await fill("name", "초안 분류")
  await fill("path", "content/browser-archive/lab")
  await fill("url", "research-archive/lab")
  await select("source", "lab-source")
  await apply(() => review.press("Enter"))
  assert.equal((await row("categories", id)).sourceId, "lab-source")
  await fill("name", label)
  await apply(() => review.click())
  assert.equal((await row("categories", id)).name, label)
  const siblings = async () =>
    (await registry()).categories
      .filter((item) => !item.parentId)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
      .map((item) => item.id)
  const before = (await siblings()).indexOf(id)
  const direction = before === 0 ? "down" : "up"
  await apply(() => page.locator("#structure-" + direction).press("Enter"))
  assert.equal((await siblings()).indexOf(id), before + (direction === "up" ? -1 : 1))

  const tree = page.locator("#category-tree")
  await page.locator("#category-tree-panel > summary").click()
  // Keep origin and target visible simultaneously while Chromium performs the native drag.
  for (const summary of await tree.locator("details[open] > summary").all()) {
    if (await summary.isVisible()) await summary.click()
  }
  await tree.scrollIntoViewIfNeeded()
  const reparent = await apply(() =>
    tree
      .getByRole("button", { name: new RegExp(label) })
      .dragTo(tree.getByRole("button", { name: /^Projects \(/ })),
  )
  assert.equal(reparent.id, id, "Dragging should move the selected category")
  assert.equal(reparent.value.parentId, "projects")
  assert.equal((await row("categories", id)).parentId, "projects")
  await page.locator("#category-tree-panel > summary").click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator("#show-library").click()
  await select("parent", "wiki")
  await apply(() => review.press("Enter"))
  assert.equal((await row("categories", id)).parentId, "wiki")
  await page.locator("#structure-enabled").uncheck()
  await apply(() => review.click())
  assert.equal((await row("categories", id)).enabled, false)
  assert.equal(await page.locator('#document-destination option[value="browser-lab"]').count(), 0)
  await page.locator("#structure-enabled").check()
  await apply(() => review.click())

  // Two tabs load the same revision. Saving one must not overwrite the newer revision.
  const second = await page.context().newPage()
  try {
    await second.goto(origin + "/api/admin")
    await second.locator("#structure-panel > summary").click()
    await second.locator("#structure-item").selectOption(id)
    await fill("description", "다른 탭에서 보존할 수정")
    await apply(() => review.click())
    await second.locator("#structure-description").fill("오래된 탭에서 수정")
    await second.locator("#structure-form").getByRole("button", { name: "변경 검토" }).click()
    await second
      .locator("#status")
      .filter({ hasText: /바뀌었습니다|새로고침/ })
      .waitFor()
    assert.equal((await row("categories", id)).description, "다른 탭에서 보존할 수정")
  } finally {
    await second.close()
  }

  const beforeMove = await note()
  assert.equal(beforeMove.path, file)
  assert.equal(beforeMove.route, target)
  await page.locator("#show-writing").click()
  await page.locator("#document-structure > summary").click()
  await page.locator("#document-destination").selectOption(id)
  await apply(() => page.locator("#document-move").click(), "move")
  const afterMove = await note()
  assert.equal(afterMove.path, file)
  assert.equal(afterMove.route, target)
  assert.equal(afterMove.categoryId, id)
  assert.equal(afterMove.markdown, beforeMove.markdown)
  await page.locator("#show-library").click()
  await page.locator("#filter-category").selectOption(id)
  await page.locator("#notes button").filter({ hasText: afterMove.title }).waitFor()
  await page.locator("#filter-category").selectOption("physical-ai")
  await page.locator("#list-status").filter({ hasText: "표시할 글이 없습니다." }).waitFor()
  await page.locator("#filter-category").selectOption("all")
  await select("kind", "category")
  await select("item", id)
  await expectConflict(() => page.locator("#structure-delete").click(), /문서가 있는 카테고리/)
  await select("kind", "source")
  await select("item", "lab-source")
  await expectConflict(
    () => page.locator("#structure-delete").click(),
    /카테고리나 문서가 있는 소스/,
  )
  await page.locator("#structure-panel > summary").click()

  // A saved note belongs to its physical source even after its logical category changes.
  const filterToggle = page.getByRole("button", { name: "필터 및 정렬", exact: true })
  await filterToggle.click()
  await page.locator("#filter-source").selectOption("lab-source")
  await page.locator("#list-status").filter({ hasText: "표시할 글이 없습니다." }).waitFor()
  await page.locator("#filter-source").selectOption("blog")
  await page.locator("#filter-tag").fill("robotics")
  await page.locator("#notes button").filter({ hasText: afterMove.title }).waitFor()
  await page.locator("#note-order").selectOption("title")
  await page.locator("#filter-tag").fill("")
  await filterToggle.click()

  await page.locator("#new-note").click()
  await page.locator("#title").fill("두 번째 격리 문서")
  await page.locator("#category").selectOption("journal")
  await page.locator("#slug").fill("browser-bulk-note")
  const seriesName = "브라우저 검증 시리즈"
  const references = ["자료 A", "https://example.org/reference"]
  await page.locator("#metadata-panel > summary").click()
  await page.locator("#document-series").fill(seriesName)
  await page.locator("#document-series-order").fill("0")
  await page.locator("#document-references").fill(references.join("\n"))
  await page.locator("#markdown").fill("## 두 번째 문서\n\n일괄 이동 시 보존되는 본문입니다.")
  await page.locator("#commit").click()
  const secondEntry = page.locator("#notes button").filter({ hasText: "두 번째 격리 문서" })
  await page.locator("#show-library").click()
  await secondEntry.waitFor()
  const secondPath = await secondEntry.getAttribute("data-path")
  const secondBefore = await note(secondPath)
  assert.equal(secondBefore.metadata.series, seriesName)
  assert.equal(secondBefore.metadata.seriesOrder, 0)
  assert.deepEqual(secondBefore.metadata.references, references)
  await page.getByRole("checkbox", { name: "글 제목 선택" }).check()
  await page.locator("#bulk-clear").press("Enter")
  assert.equal(await page.locator("#bulk-controls").isVisible(), false)
  await page.getByRole("checkbox", { name: "글 제목 선택" }).check()
  await page.getByRole("checkbox", { name: "두 번째 격리 문서 선택" }).check()
  await page.locator("#bulk-destination").selectOption("wiki")
  const updates = countRefUpdates()
  const batch = await apply(() => page.locator("#bulk-move").press("Enter"), "move")
  assert.deepEqual(batch.documents.map((doc) => doc.path).sort(), [file, secondPath].sort())
  assert.equal(countRefUpdates() - updates, 1)
  await page.locator("#bulk-controls").waitFor({ state: "hidden" })
  for (const previous of [afterMove, secondBefore]) {
    const moved = await note(previous.path)
    assert.equal(moved.categoryId, "wiki")
    assert.equal(moved.route, previous.route)
    assert.equal(moved.markdown, previous.markdown)
  }

  if (evidence) await mkdir(evidence, { recursive: true })
  const colors = []
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 1000],
  ]) {
    for (const colorScheme of ["light", "dark"]) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      await page.evaluate(() => window.scrollTo(0, 0))
      const metrics = await page.evaluate(() => ({
        width: innerWidth,
        document: document.documentElement.scrollWidth,
        background: getComputedStyle(document.documentElement).backgroundColor,
        panel: getComputedStyle(document.querySelector(".dashboard")).backgroundColor,
      }))
      assert.ok(metrics.document <= metrics.width, JSON.stringify(metrics))
      const first = await page.locator("#notes button").first().boundingBox()
      assert.ok(
        first && first.y >= 0 && first.y + first.height <= height,
        "First title must be visible on arrival",
      )
      colors.push(metrics.background + metrics.panel)
      if (evidence)
        await page.screenshot({
          path: path.join(evidence, "admin-" + width + "-" + colorScheme + ".png"),
        })
    }
  }
  assert.notEqual(colors[0], colors[1], "Admin surfaces should respond to the system color scheme")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.locator("#notes button").filter({ hasText: afterMove.title }).waitFor()
  await secondEntry.click()
  await page.locator("#metadata-panel > summary").click()
  assert.equal(await page.locator("#document-series").inputValue(), seriesName)
  assert.equal(await page.locator("#document-series-order").inputValue(), "0")
  assert.equal(await page.locator("#document-references").inputValue(), references.join("\n"))
  await page.locator("#metadata-panel > summary").click()
  await page.locator("#show-library").click()
  await page.locator("#structure-panel > summary").press("Enter")
  await page.locator("#structure-item").focus()
  assert.ok(
    await page.locator("#structure-item").evaluate((element) => element === document.activeElement),
  )
  if (evidence) await page.screenshot({ path: path.join(evidence, "admin-structure-mobile.png") })
  await page.locator("#structure-panel > summary").press("Enter")
  await page.locator("#show-writing").click()
  await page.locator("#markdown").focus()
  const writer = await page.locator("#markdown").boundingBox()
  assert.ok(
    writer.width >= 260 && writer.height >= 200,
    "Mobile writing area must fit multiline input",
  )
  if (evidence) await page.screenshot({ path: path.join(evidence, "admin-writing-mobile.png") })
  console.log(
    "Isolated CMS structure and document management passed at five viewport sizes in light and dark mode.",
  )
}
