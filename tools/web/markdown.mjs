import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkRehype from "remark-rehype"
import rehypeKatex from "rehype-katex"
import { toHtml } from "hast-util-to-html"
import { visit } from "unist-util-visit"

export const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
const renderer = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype)
  .use(rehypeKatex, { trust: false, strict: "ignore" })

export async function renderMarkdown(
  body,
  { base = "/blog/", attachments = new Map(), imageOrigin } = {},
) {
  const tree = await renderer.run(renderer.parse(body))
  visit(tree, "element", (element) => {
    // Preview links are inert so clicks cannot replace the editor's preview frame.
    if (element.tagName === "a") delete element.properties.href
    if (element.tagName !== "img" || typeof element.properties.src !== "string") return
    const src = element.properties.src
    const image = attachments.get(src)
    if (image) {
      element.properties.src = "data:" + image.mime + ";base64," + image.bytes
      return
    }
    try {
      const location = new URL(src, (imageOrigin ?? "https://preview.invalid") + base)
      if (
        location.origin === (imageOrigin ?? "https://preview.invalid") &&
        location.pathname.startsWith("/blog/")
      ) {
        element.properties.src = (imageOrigin ?? "") + location.pathname + location.search
        return
      }
    } catch {
      // Omit invalid or external image sources.
    }
    delete element.properties.src
  })
  return { html: toHtml(tree) }
}
