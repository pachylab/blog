import assert from "node:assert/strict"
import path from "node:path"

const exampleTemplate = {
  type: "experiment",
  title: "반복 측정 기록",
  body: "## 측정 조건\n\n- 날짜와 환경\n- 반복 횟수\n\n## 관찰 결과\n\n측정값을 기록합니다.\n",
}

export async function saveTemplateFromEditor(page, screenshot, { demo = false } = {}) {
  const readArticle = () =>
    Promise.all(
      ["#title", "#markdown", "#document-type"].map((id) => page.locator(id).inputValue()),
    )
  const before = await readArticle()
  await page.locator("#template-panel > summary").click()
  await page.locator("#template-type").selectOption(exampleTemplate.type)
  const template = { ...exampleTemplate }
  const title = page.locator("#template-title")
  const body = page.locator("#template-body")
  // A site owner can choose the same title as this fixture.
  if ((await title.inputValue()) === template.title) template.title += " (수정)"
  await title.fill(template.title)
  if (demo) {
    const invalid = "[보관 파일](ftp://example.org/archive)"
    await body.fill(invalid)
    await page.locator("#template-save").click()
    await page.locator('#template-status[data-error="true"]').waitFor()
    assert.equal(await title.inputValue(), template.title)
    assert.equal(await body.inputValue(), invalid)
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("pachylab-demo-v2:templates")),
      null,
    )
  }
  await body.fill(template.body)
  await page.locator("#template-save").click()
  await page
    .locator("#template-status")
    .filter({ hasText: /저장했습니다/ })
    .waitFor()
  assert.deepEqual(
    await readArticle(),
    before,
    "Saving a template must preserve the active article",
  )
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (screenshot) {
    await page.locator("#template-panel").scrollIntoViewIfNeeded()
    await page.screenshot({ path: screenshot })
  }
  await page.locator("#template-panel > summary").click()
  return template
}

export async function insertSavedTemplate(page, template) {
  assert.equal(await page.locator("#title").inputValue(), "")
  assert.equal(await page.locator("#markdown").inputValue(), "")
  await page.locator("#metadata-panel > summary").click()
  await page.locator("#document-type").selectOption(template.type)
  await page.locator("#insert-template").click()
  assert.equal(await page.locator("#title").inputValue(), template.title)
  assert.equal(await page.locator("#markdown").inputValue(), template.body)
  await page.locator("#metadata-panel > summary").click()
}

export async function verifyGitTemplate(page, origin, evidence) {
  const stale = await page.context().newPage()
  let savedTemplate
  try {
    await stale.goto(origin + "/api/admin")
    await stale.locator("#template-panel > summary").click()
    await stale.locator("#template-type").selectOption(exampleTemplate.type)
    await stale.locator("#template-title").fill("다른 탭의 미저장 제목")

    savedTemplate = await saveTemplateFromEditor(
      page,
      evidence && path.join(evidence, "admin-template-edit.png"),
    )
    const rejected = stale.waitForResponse(
      (response) =>
        response.url() === origin + "/api/admin?action=template" &&
        response.request().method() === "POST",
    )
    await stale.locator("#template-save").click()
    assert.equal((await rejected).status(), 409)
    await stale.locator("#template-conflict").waitFor()
    assert.equal(await stale.locator("#template-title").inputValue(), "다른 탭의 미저장 제목")
    assert.equal(await stale.locator("#template-latest-title").inputValue(), savedTemplate.title)
    assert.equal(await stale.locator("#template-latest-body").inputValue(), savedTemplate.body)
    assert.ok(await stale.locator("#template-save").isDisabled())
    stale.once("dialog", (dialog) => dialog.accept())
    await stale.locator("#template-reload").click()
    await stale.waitForFunction(
      (title) => document.querySelector("#template-title").value === title,
      savedTemplate.title,
    )
    assert.equal(await stale.locator("#template-body").inputValue(), savedTemplate.body)
  } finally {
    await stale.close()
  }
  await page.reload()
  await page.locator("#new-note").click()
  await insertSavedTemplate(page, savedTemplate)
  await page.locator("#category").selectOption("physical-ai")
  await page.locator("#slug").fill("browser-template-note")
  const saved = page.waitForResponse(
    (response) =>
      response.url() === origin + "/api/admin?action=publish" &&
      response.request().method() === "POST",
  )
  await page.locator("#commit").click()
  const result = await saved
  assert.equal(result.status(), 200)
  const { path: savedPath } = await result.json()
  const opened = await page.request.get(
    origin + "/api/admin?" + new URLSearchParams({ action: "note", path: savedPath }),
  )
  assert.equal(opened.status(), 200)
  const note = await opened.json()
  assert.equal(note.markdown, savedTemplate.body)
  assert.equal(note.title, savedTemplate.title)
  assert.equal(note.metadata.type, savedTemplate.type)
  console.log(
    "Isolated template saved to Git, survived reload, rejected a stale writer and produced a saved post.",
  )
}
