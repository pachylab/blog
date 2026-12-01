import { parsers, printers } from "prettier/plugins/markdown"

const projectOptions = {
  printWidth: 100,
  quoteProps: "as-needed",
  trailingComma: "all",
  tabWidth: 2,
  semi: false,
}

const literalTypes = new Set([
  "frontMatter",
  "code",
  "inlineCode",
  "math",
  "inlineMath",
  "wikiLink",
  "break",
])
const containsLiteral = (node) =>
  literalTypes.has(node.type) || node.children?.some(containsLiteral)

function preserveBlockSpacing(nodes, options) {
  const source = options.originalText
  let result = ""
  let end = 0
  for (const node of nodes) {
    const start = options.locStart(node)
    const gap = source.slice(end, start)
    result += end && /^\s*\n\s*$/.test(gap) ? "\n\n" : gap
    end = options.locEnd(node)
    result += source.slice(start, end)
  }
  result += source.slice(end)
  return result.endsWith("\n") ? result : result + "\n"
}

// Keep the surrounding list or blockquote with a literal so its indentation stays meaningful.
const contentPlugin = {
  parsers: { markdown: { ...parsers.markdown, astFormat: "quartz-content" } },
  printers: {
    "quartz-content": {
      ...printers.mdast,
      print(path, options, print, args) {
        if (path.node.type === "root") {
          const nodes = path.node.children
          // Prettier trims the last line of even an ignored block (e.g. indented code).
          if (
            nodes.some(
              (node) =>
                containsLiteral(node) &&
                /[ \t]/.test(options.originalText[options.locEnd(node) - 1] ?? ""),
            )
          ) {
            return preserveBlockSpacing(nodes, options)
          }
        }
        return printers.mdast.print(path, options, print, args)
      },
      hasPrettierIgnore(path) {
        return (
          (path.parent?.type === "root" && containsLiteral(path.node)) ||
          printers.mdast.hasPrettierIgnore(path)
        )
      },
    },
  },
}

export const contentOptions = {
  ...projectOptions,
  parser: "markdown",
  plugins: [contentPlugin],
  embeddedLanguageFormatting: "off",
  proseWrap: "preserve",
}

export default {
  ...projectOptions,
  overrides: [{ files: "content/**/*.md", options: contentOptions }],
}
