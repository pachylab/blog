import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import { fixtureRegistry } from "./content-registry.mjs"
import { collectContent } from "../../tools/content/collect.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
const run = promisify(execFile)

export const literalCode = 'const label = "로봇"  \nconsole.log(label)'
export function articleBody(image, ending = "\n") {
  return [
    "",
    "",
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
    "soft continuation",
    "같은 문단입니다.",
    "",
    "> 실험 기록",
    ">",
    "> > nested quote",
    "",
    "**굵은 글씨**, _emphasis_ 그리고 `gain = 2`",
    "",
    "- 센서",
    "  - nested sensor",
    "",
    "| 항목 | Value |",
    "| --- | --- |",
    "| 축 | X |",
    "",
    "```js",
    ...literalCode.split("\n"),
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
  ].join(ending)
}

// esbuild writes into quartz/.quartz-cache even when the output directory is overridden.
export async function installQuartzFixture(work) {
  await cp(path.join(root, "quartz"), path.join(work, "quartz"), {
    recursive: true,
    filter: (source) => path.basename(source) !== ".quartz-cache",
  })
  for (const name of ["package.json", "tsconfig.json", "quartz.config.ts", "quartz.layout.ts"]) {
    await cp(path.join(root, name), path.join(work, name))
  }
  await cp(path.join(root, "tools/content"), path.join(work, "tools/content"), { recursive: true })
  await mkdir(path.join(work, "tools/web"), { recursive: true })
  for (const file of ["targets.mjs", "markdown.mjs"]) {
    await cp(path.join(root, "tools/web", file), path.join(work, "tools/web", file))
  }
  await symlink(path.join(root, "node_modules"), path.join(work, "node_modules"), "dir")
}

export async function addReferencePages(work) {
  await mkdir(path.join(work, "content"), { recursive: true })
  await writeFile(path.join(work, "content/glossary.md"), "---\ntitle: 용어집\n---\n\n# Terms\n")
  await writeFile(path.join(work, "content/index.md"), "# Home\n")
}

export async function checkPublishedTree(t, files, post, expectedImage) {
  const scratch = await mkdtemp(path.join(tmpdir(), "quartz-cms-output-"))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const seed = path.join(scratch, "repository")
  const work = path.join(scratch, "checkout")
  await addReferencePages(seed)
  const registry = fixtureRegistry()
  await writeFile(path.join(seed, "content-registry.json"), JSON.stringify(registry))
  await cp(path.join(root, ".gitattributes"), path.join(seed, ".gitattributes"))
  const git = (args, cwd = seed, options = {}) => run("git", args, { cwd, ...options })
  await git(["init", "--quiet", "-b", "codex/mvp"])
  await git(["config", "user.name", "Fixture"])
  await git(["config", "user.email", "fixture@example.invalid"])
  await git(["config", "core.autocrlf", "true"])
  await git(["add", ".gitattributes", "content-registry.json", "content"])
  await git(["commit", "--quiet", "-m", "Fixture source and referenced pages"])

  for (const [name, bytes] of files) {
    const target = path.join(seed, name)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
  await git(["add", "--", ...files.keys()])
  const tree = (await git(["write-tree"])).stdout.trim()
  await git(["commit", "--quiet", "-m", "Store online CMS blobs"])
  const revision = (await git(["rev-parse", "HEAD"])).stdout.trim()

  await git(["clone", "--quiet", "--no-local", "--no-checkout", seed, work], scratch)
  await git(["checkout", "--quiet", "--detach", revision], work)
  assert.equal((await git(["rev-parse", "HEAD^{tree}"], work)).stdout.trim(), tree)
  assert.equal((await git(["status", "--porcelain"], work)).stdout, "")
  for (const [name, bytes] of files) {
    const object = await git(["show", revision + ":" + name], work, { encoding: "buffer" })
    assert.deepEqual(object.stdout, bytes)
    assert.deepEqual(await readFile(path.join(work, name)), bytes)
  }
  t.diagnostic("Isolated online CMS Git tree " + tree + ", commit " + revision)
  await installQuartzFixture(work)
  await run("npm", ["run", "check:markdown"], { cwd: work })
  const directory = path.join(work, "collected")
  const manifest = await collectContent({
    root: work,
    output: directory,
    registry,
    revision,
  })
  const origins = path.join(work, "origins.json")
  await writeFile(origins, JSON.stringify(manifest))
  await run(
    process.execPath,
    ["quartz/bootstrap-cli.mjs", "build", "--directory", directory, "--concurrency=1"],
    {
      cwd: work,
      env: { ...process.env, PACHYLAB_CONTENT_ORIGIN_MANIFEST: origins },
    },
  )
  const published = manifest.files.find((entry) => entry.physicalPath === post)
  assert.ok(published)
  const route = published.publishedPath.replace(/\.md$/, ".html")
  const html = await readFile(path.join(work, "public", route), "utf8")
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1]
  assert.ok(article)
  assert.doesNotMatch(html, /class="research-history"|GitHub에서 수정 이력 보기/)
  assert.match(article, /<h2\b[^>]*>[\s\S]*?제목/)
  assert.match(article, /첫째 줄<br\s*\/?>(?:\s*)Second line\./)
  assert.match(article, /soft continuation\s+같은 문단입니다\./)
  assert.match(article, /<blockquote>\s*<p>실험 기록<\/p>\s*<blockquote>\s*<p>nested quote/)
  assert.match(
    article,
    /<strong>굵은 글씨<\/strong>, <em>emphasis<\/em> 그리고 <code>gain = 2<\/code>/,
  )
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
