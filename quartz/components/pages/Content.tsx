import { ComponentChildren } from "preact"
import { htmlToJsx } from "../../util/jsx"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"

const Content: QuartzComponent = ({ fileData, tree }: QuartzComponentProps) => {
  const content = htmlToJsx(fileData.filePath!, tree) as ComponentChildren
  const classes: string[] = fileData.frontmatter?.cssclasses ?? []
  const classString = ["popover-hint", ...classes].join(" ")
  if (fileData.slug === "index") {
    return (
      <details class="archive-introduction">
        <summary>기존 소개와 링크</summary>
        <article class={classString}>{content}</article>
      </details>
    )
  }
  return <article class={classString}>{content}</article>
}

export default (() => Content) satisfies QuartzComponentConstructor
