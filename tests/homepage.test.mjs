import assert from "node:assert/strict"
import { access, readFile } from "node:fs/promises"
import { test } from "node:test"
import matter from "gray-matter"

const contentRoot = new URL("../content/", import.meta.url)

test("homepage is published with its current title", async () => {
  const homepage = matter(await readFile(new URL("index.md", contentRoot), "utf8"))
  assert.equal(homepage.data.title, "Pachylab Blog")
  assert.notEqual(homepage.data.draft, true)
})

test("homepage navigation resolves to existing Markdown notes", async () => {
  const homepage = matter(await readFile(new URL("index.md", contentRoot), "utf8"))
  const slugs = [...homepage.content.matchAll(/\[\[([^|\]]+)\|[^\]]+\]\]/g)].map(
    (match) => match[1],
  )
  assert.deepEqual(slugs, ["journal/index", "wiki/index", "about"])
  await Promise.all(slugs.map((slug) => access(new URL(slug + ".md", contentRoot))))
})
