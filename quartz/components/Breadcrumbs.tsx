import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import breadcrumbsStyle from "./styles/breadcrumbs.scss"
import { FullSlug, SimpleSlug, resolveRelative, simplifySlug } from "../util/path"
import { classNames } from "../util/lang"
import { trieFromAllFiles } from "../util/ctx"
import type { QuartzPluginData } from "../plugins/vfile"

type CrumbData = {
  displayName: string
  path: string
}

interface BreadcrumbOptions {
  /**
   * Symbol between crumbs
   */
  spacerSymbol: string
  /**
   * Name of first crumb
   */
  rootName: string
  /**
   * Whether to look up frontmatter title for folders (could cause performance problems with big vaults)
   */
  resolveFrontmatterTitle: boolean
  /**
   * Whether to display the current page in the breadcrumbs.
   */
  showCurrentPage: boolean
  trail?: (
    file: QuartzPluginData,
    allFiles: QuartzPluginData[],
  ) => { name: string; slug: FullSlug }[] | undefined
}

const defaultOptions: BreadcrumbOptions = {
  spacerSymbol: "❯",
  rootName: "Home",
  resolveFrontmatterTitle: true,
  showCurrentPage: true,
}

function formatCrumb(
  displayName: string,
  baseSlug: FullSlug,
  currentSlug: SimpleSlug,
  preserveHyphen: boolean,
): CrumbData {
  return {
    displayName: preserveHyphen ? displayName : displayName.replaceAll("-", " "),
    path: resolveRelative(baseSlug, currentSlug),
  }
}

export default ((opts?: Partial<BreadcrumbOptions>) => {
  const options: BreadcrumbOptions = { ...defaultOptions, ...opts }
  const Breadcrumbs: QuartzComponent = ({
    fileData,
    allFiles,
    displayClass,
  }: QuartzComponentProps) => {
    const slug = fileData.slug!

    if (slug.startsWith("tags/") && slug !== "tags/index") {
      const crumbs: CrumbData[] = [
        {
          displayName: options.rootName,
          path: resolveRelative(slug, "index" as SimpleSlug),
        },
        {
          displayName: "Tags",
          path: resolveRelative(slug, "tags" as SimpleSlug),
        },
        {
          displayName: fileData.frontmatter?.title ?? slug.replace(/^tags\//, "태그: "),
          path: "",
        },
      ]

      return (
        <nav class={classNames(displayClass, "breadcrumb-container")} aria-label="breadcrumbs">
          {crumbs.map((crumb, index) => {
            const isCurrentPage = index === crumbs.length - 1
            const classes = ["breadcrumb-element"]

            if (isCurrentPage) {
              classes.push("breadcrumb-note")
            }

            return (
              <div class={classes.join(" ")}>
                <a href={crumb.path}>{crumb.displayName}</a>
                {!isCurrentPage && <p>{` ${options.spacerSymbol} `}</p>}
              </div>
            )
          })}
        </nav>
      )
    }

    const registered = options.trail?.(fileData, allFiles)
    const crumbs: CrumbData[] = []
    if (registered) {
      crumbs.push(formatCrumb(options.rootName, slug, "/" as SimpleSlug, true))
      for (const item of registered) {
        crumbs.push(formatCrumb(item.name, slug, simplifySlug(item.slug), true))
      }
    } else {
      const pathNodes = trieFromAllFiles(allFiles).ancestryChain(slug.split("/"))
      if (!pathNodes) return null
      for (const [index, node] of pathNodes.entries()) {
        const titled =
          options.resolveFrontmatterTitle &&
          Boolean(node.data?.title && node.data.title !== "index")
        const name = index === 0 ? options.rootName : titled ? node.data!.title : node.displayName
        crumbs.push(formatCrumb(name, slug, simplifySlug(node.slug), titled || index === 0))
      }
    }
    if (crumbs.length) crumbs[crumbs.length - 1].path = ""

    if (!options.showCurrentPage) {
      crumbs.pop()
    }

    const isCurrentPageNote =
      Boolean(fileData.filePath) &&
      slug !== "index" &&
      !slug.endsWith("/index") &&
      !slug.startsWith("tags/")

    return (
      <nav class={classNames(displayClass, "breadcrumb-container")} aria-label="breadcrumbs">
        {crumbs.map((crumb, index) => {
          const isCurrentPage = index === crumbs.length - 1
          const classes = ["breadcrumb-element"]

          if (isCurrentPage && isCurrentPageNote) {
            classes.push("breadcrumb-note")
          }

          return (
            <div class={classes.join(" ")}>
              <a href={crumb.path} aria-current={isCurrentPage ? "page" : undefined}>
                {crumb.displayName}
              </a>
              {!isCurrentPage && <p>{` ${options.spacerSymbol} `}</p>}
            </div>
          )
        })}
      </nav>
    )
  }
  Breadcrumbs.css = breadcrumbsStyle

  return Breadcrumbs
}) satisfies QuartzComponentConstructor
