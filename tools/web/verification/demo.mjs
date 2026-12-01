import assert from "node:assert/strict"
import path from "node:path"
import { insertSavedTemplate, saveTemplateFromEditor } from "./templates.mjs"

async function verifyWritingWidth(page, sample, evidence) {
  const viewport = page.viewportSize().width
  const source = page.locator("#markdown")
  const library = page.locator("#library")
  const toggle = page.locator("#toggle-library")
  assert.equal(await toggle.getAttribute("aria-controls"), "library")
  assert.equal(await toggle.getAttribute("aria-expanded"), "true")
  assert.equal(await page.locator("#preview-pane").isVisible(), false)
  const openWidth = (await source.boundingBox()).width

  await page.locator("#query").fill("작성 순서")
  const other = page.getByRole("button", { name: /Markdown 작성 예제/ })
  await page.locator("#list-status").getByText("1개", { exact: true }).waitFor()
  await other.press("Enter")
  await library.waitFor({ state: "hidden" })
  const focusedWidth = (await source.boundingBox()).width
  assert.ok(
    focusedWidth > openWidth && focusedWidth > viewport * 0.85,
    `Writing area with the library hidden: ${focusedWidth}px of ${viewport}px`,
  )
  assert.equal(await toggle.getAttribute("aria-expanded"), "false")
  await page.screenshot({ path: path.join(evidence, "admin-desktop-writing.png") })
  await toggle.press("Enter")
  assert.equal(await page.locator("#query").inputValue(), "작성 순서")
  assert.equal(await other.getAttribute("aria-current"), "true")
  await page.locator("#query").fill("")
  await sample.click()
  await library.waitFor({ state: "hidden" })
  await page.getByRole("button", { name: "나란히", exact: true }).click()
  const splitWidth = (await source.boundingBox()).width
  const previewWidth = (await page.locator("#preview").boundingBox()).width
  assert.ok(splitWidth > viewport * 0.4 && previewWidth > viewport * 0.4)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    `Desktop editor at ${viewport}px: library open ${openWidth}px, hidden ${focusedWidth}px, split ${splitWidth}px + ${previewWidth}px.`,
  )
}

export async function verifyDemo(page, origin, evidence, { mobile = false } = {}) {
  const unexpected = []
  const monitor = (request) => {
    const url = new URL(request.url())
    if (url.origin !== origin || url.pathname === "/api/admin" || request.method() !== "GET") {
      unexpected.push([request.method(), request.url()])
    }
  }
  page.on("request", monitor)
  const response = await page.goto(origin + "/admin-demo")
  assert.equal(response?.status(), 200)
  await page.getByText("GitHub 저장과 발행은 비활성화되어 있습니다.", { exact: false }).waitFor()
  const sample = page.getByRole("button", { name: /센서 노트 예제/ })
  await sample.waitFor()
  assert.equal(await page.getByRole("heading", { level: 1, name: "글 편집" }).count(), 1)
  const first = await sample.boundingBox()
  assert.ok(first && first.y >= 0 && first.y + first.height <= page.viewportSize().height)
  assert.ok(await page.locator("#commit").isDisabled())
  const preview = page.frameLocator("#preview")

  if (mobile) {
    assert.equal(await page.locator("#toggle-library").isVisible(), false)
    assert.equal(await page.locator("#writing").isVisible(), false)
    await page.screenshot({ path: path.join(evidence, "admin-demo-mobile-list.png") })
    await page.locator("#query").fill("센서")
    await page.locator("#list-status").getByText("1개", { exact: true }).waitFor()
    await sample.click()
    assert.equal(await page.locator("#show-writing").getAttribute("aria-pressed"), "true")
    assert.equal(
      await page.locator("#editor-heading").evaluate((el) => el === document.activeElement),
      true,
    )
    assert.ok(await page.locator("#markdown").isVisible())
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const textarea = page.locator("#markdown")
    const edited = (await textarea.inputValue()) + "\n임시 편집 중\n"
    await textarea.fill(edited)
    await page.locator("#commit").scrollIntoViewIfNeeded()
    const switcher = await page.locator("#show-library").boundingBox()
    assert.ok(
      switcher && switcher.y >= 0 && switcher.y + switcher.height <= page.viewportSize().height,
    )
    await page.locator("#show-library").click()
    assert.equal(await page.locator("#query").inputValue(), "센서")
    assert.equal(await sample.getAttribute("aria-current"), "true")
    await sample.click()
    assert.equal(await textarea.inputValue(), edited)
    await page.getByRole("button", { name: "미리보기", exact: true }).click()
  } else {
    await verifyWritingWidth(page, sample, evidence)
  }
  await preview.locator(".katex").waitFor()
  await preview.locator(".diagram svg").waitFor()
  await preview.locator("code.language-python").waitFor()
  await preview.getByRole("table").waitFor()
  const frame = await page.locator("#preview").elementHandle()
  assert.equal(await frame.getAttribute("sandbox"), "allow-scripts")
  assert.equal(await (await frame.contentFrame()).evaluate(() => self.origin), "null")
  await page.screenshot({
    path: path.join(evidence, mobile ? "admin-demo-mobile.png" : "admin-demo.png"),
  })
  const savedTemplate = await saveTemplateFromEditor(
    page,
    path.join(evidence, mobile ? "admin-template-demo-mobile.png" : "admin-template-demo.png"),
    { demo: true },
  )

  if (!mobile) {
    await page.getByRole("button", { name: "편집", exact: true }).click()
    assert.equal(await page.locator("#preview-pane").isVisible(), false)
    assert.ok(
      (await page.locator("#markdown").boundingBox()).width > page.viewportSize().width * 0.85,
    )
    await page.getByRole("button", { name: "글 목록 열기", exact: true }).click()
    await page.getByRole("button", { name: "필터 및 정렬" }).click()
    await page.locator("#filter-source").selectOption("blog")
    await page.locator("#filter-tag").fill("센서")
    await page.locator("#list-status").getByText("1개", { exact: true }).waitFor()
    await sample.waitFor()
    await page.locator("#filter-tag").fill("")
    await page.locator("#filter-source").selectOption("")
    await page.getByRole("button", { name: "필터 및 정렬" }).click()
    await page.locator("#query").fill("이동 평균")
    await page.locator("#list-status").getByText("1개", { exact: true }).waitFor()
    await page.locator("#query").fill("")
    await page.getByRole("button", { name: "새 글", exact: true }).click()
    await page.locator("#library").waitFor({ state: "hidden" })
    await insertSavedTemplate(page, savedTemplate)
    await page.locator("#title").fill("체험용 글")
    await page.locator("#slug").fill("preview-only")
    await page.locator("#subcategory").fill("sensors/vision")
    await page.locator("#code-language").selectOption("typescript")
    await page.getByRole("button", { name: "코드 삽입" }).click()
    assert.match(await page.locator("#markdown").inputValue(), /```typescript/)
    await page.locator("#markdown").fill("## 실시간 변경\n\n이 글은 체험용입니다.\n")
    await page.getByRole("button", { name: "나란히", exact: true }).click()
    await preview.getByRole("heading", { name: "실시간 변경" }).waitFor()
    await setImage(page, "picker")
    await setImage(page, "drop")
    await setImage(page, "paste")
    await page.waitForFunction(
      () => document.querySelector("#markdown").value.match(/!\[첨부 이미지\]/g)?.length === 3,
    )
    await preview.locator("img").last().waitFor()
    assert.equal(await preview.locator("img").count(), 3)
    for (const image of await preview.locator("img").all()) {
      await image.evaluate((img) => img.decode())
    }
    const draft = await page.locator("#markdown").inputValue()
    await page.getByRole("button", { name: "글 목록 열기", exact: true }).click()
    page.once("dialog", (dialog) => dialog.dismiss())
    await sample.click()
    assert.equal(await page.locator("#library").isVisible(), true)
    await page.getByRole("button", { name: "글 목록 숨기기", exact: true }).click()
    assert.equal(await page.locator("#markdown").inputValue(), draft)
    assert.equal(await page.locator("#title").inputValue(), "체험용 글")
    assert.equal(await preview.locator("img").count(), 3)
    await page.getByText("이 탭에 임시 저장했습니다.", { exact: true }).waitFor()
    page.once("dialog", (dialog) => dialog.accept())
    await page.reload()
    await page.getByText("이 탭의 임시 글을 복원했습니다.").waitFor()
    assert.equal(await page.locator("#title").inputValue(), "체험용 글")
    await page.getByRole("button", { name: "나란히", exact: true }).click()
    await preview.locator("img").last().waitFor()
    assert.equal(await preview.locator("img").count(), 3)
  } else {
    await page.locator("#show-library").click()
    page.once("dialog", (dialog) => dialog.accept())
    await page.locator("#new-note").click()
    await insertSavedTemplate(page, savedTemplate)
  }
  await page.locator("#template-panel > summary").click()
  await page.locator("#template-type").selectOption(savedTemplate.type)
  assert.equal(await page.locator("#template-title").inputValue(), savedTemplate.title)
  assert.equal(await page.locator("#template-body").inputValue(), savedTemplate.body)
  assert.deepEqual(unexpected, [])
  page.off("request", monitor)
}

export async function setImage(page, method) {
  const source = await page.evaluate((type) => {
    const canvas = document.createElement("canvas")
    canvas.width = 8
    canvas.height = 8
    const context = canvas.getContext("2d")
    context.fillStyle = { picker: "green", drop: "navy", paste: "red" }[type]
    context.fillRect(0, 0, 8, 8)
    return canvas.toDataURL("image/png").split(",")[1]
  }, method)
  const buffer = Buffer.from(source, "base64")
  if (method === "picker") {
    await page
      .locator("#image")
      .setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer })
  } else {
    await page.locator("#markdown").evaluate(
      (editor, { data, type }) => {
        const transfer = new DataTransfer()
        transfer.items.add(
          new File([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], "fixture.png", {
            type: "image/png",
          }),
        )
        const event =
          type === "drop"
            ? new DragEvent("drop", { bubbles: true, dataTransfer: transfer })
            : new ClipboardEvent("paste", { bubbles: true, clipboardData: transfer })
        editor.dispatchEvent(event)
      },
      { data: source, type: method },
    )
  }
  await page.locator("#image").waitFor({ state: "visible" })
  await page.waitForFunction(() => !document.querySelector("#editor-fields").disabled)
  return buffer
}
