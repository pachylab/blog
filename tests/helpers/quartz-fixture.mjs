import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const root = fileURLToPath(new URL("../../", import.meta.url))
const run = promisify(execFile)

export const literalCode = 'const label = "로봇"  \nconsole.log(label)'
export function articleBody(image) {
  return [
    "## 제목",
    "",
    "이것은 테스트 입니다.",
    "",
    "",
    "![첨부 이미지](" + image + ")",
    "",
    "첫째 줄  ",
    "Second line.",
    "",
    "- 센서",
    "  - nested sensor",
    "",
    "| 항목 | Value |",
    "| --- | --- |",
    "| 축 | X |",
    "",
    "```js",
    literalCode,
    "```",
    "",
    "인라인 $x^2$",
    "",
    "$$",
    "\\frac{1}{2}",
    "$$",
    "",
    "```mermaid",
    "flowchart LR",
    "  Sensor --> Robot",
    "```",
    "",
    "[[glossary|참고 문서]]",
  ].join("\n")
}

// Build the Git tree assembled by the CMS in a separate Quartz working directory.
// esbuild writes into quartz/.quartz-cache, even when the output directory is overridden.
export async function checkPublishedTree(t, files, post, expectedImage) {
  const work = await mkdtemp(path.join(tmpdir(), "quartz-cms-output-"))
  t.after(() => rm(work, { recursive: true, force: true }))
  await cp(path.join(root, "quartz"), path.join(work, "quartz"), {
    recursive: true,
    filter: (source) => path.basename(source) !== ".quartz-cache",
  })
  for (const name of [
    "package.json",
    "tsconfig.json",
    "quartz.config.ts",
    "quartz.layout.ts",
    "prettier.config.mjs",
    ".prettierignore",
  ]) {
    await cp(path.join(root, name), path.join(work, name))
  }
  await symlink(path.join(root, "node_modules"), path.join(work, "node_modules"), "dir")
  for (const [name, bytes] of files) {
    const target = path.join(work, name)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
  await writeFile(path.join(work, "content/glossary.md"), "---\ntitle: 용어집\n---\n\n# Terms\n")
  await writeFile(path.join(work, "content/index.md"), "# Home\n")
  await run("npm", ["run", "check:markdown"], { cwd: work })
  await run(process.execPath, ["quartz/bootstrap-cli.mjs", "build", "--concurrency=1"], {
    cwd: work,
  })
  const route = post.slice("content/".length, -3) + ".html"
  const html = await readFile(path.join(work, "public", route), "utf8")
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1]
  assert.ok(article)
  assert.match(article, /<h2\b[^>]*>[\s\S]*?제목/)
  assert.match(article, /첫째 줄<br\s*\/?>(?:\s*)Second line\./)
  assert.match(article, /센서\s*<ul>\s*<li>nested sensor/)
  assert.match(article, /<table>[\s\S]*?<td>축<\/td>[\s\S]*?<td>X<\/td>/)
  assert.match(article, /data-language="js"/)
  assert.match(article, /class="katex"/)
  assert.match(article, /class="katex-display"/)
  assert.match(article, /class="mermaid"[^>]*>[\s\S]*?Sensor --(?:>|&gt;) Robot/)
  const link = article.match(/<a [^>]*href="([^"]+)"[^>]*>참고 문서<\/a>/)?.[1]
  const pageUrl = new URL(route, "https://fixture.invalid/")
  assert.ok(link)
  assert.equal(new URL(link, pageUrl).pathname, "/glossary")
  const src = article.match(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/)?.[1]
  assert.ok(src)
  const image = new URL(src, pageUrl)
  assert.equal(image.origin, pageUrl.origin)
  assert.deepEqual(
    await readFile(path.join(work, "public", decodeURIComponent(image.pathname))),
    expectedImage,
  )
}
