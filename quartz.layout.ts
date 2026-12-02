import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"
import PostNavigation from "./quartz/components/PostNavigation"
import {
  ArchiveHeader,
  ArchiveHome,
  ArchiveTitle,
  ResearchMeta,
  ResearchSources,
} from "./quartz/components/ResearchArchive"
import { archiveBreadcrumbs, hiddenNavigation, publicNavigation } from "./quartz/util/publicContent"

const breadcrumbs = Component.Breadcrumbs({ trail: archiveBreadcrumbs })

const sidebar = [
  Component.PageTitle(),
  Component.MobileOnly(Component.Spacer()),
  Component.Flex({
    components: [
      { Component: Component.Search(), grow: true },
      { Component: Component.Darkmode() },
      { Component: Component.DesktopOnly(Component.ReaderMode()) },
    ],
  }),
  Component.Explorer({
    folderClickBehavior: "link",
    folderDefaultState: "open",
    useSavedState: true,
    navigation: publicNavigation,
    hiddenNavigation,
  }),
]

// components shared across all pages
export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [ArchiveHeader],
  afterBody: [ResearchSources, PostNavigation],
  footer: Component.Footer({
    links: {},
  }),
}

// components for pages that display a single page (e.g. a single note)
export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    ArchiveHome,
    Component.ConditionalRender({
      component: breadcrumbs,
      condition: (page) => page.fileData.slug !== "index",
    }),
    Component.ConditionalRender({
      component: ArchiveTitle,
      condition: (page) => page.fileData.slug !== "index",
    }),
    ResearchMeta,
    Component.MobileOnly(Component.TableOfContents({ layout: "legacy" })),
    Component.ConditionalRender({
      component: Component.ContentMeta(),
      condition: (page) =>
        page.fileData.slug !== "index" && page.fileData.frontmatter?.listing !== true,
    }),
  ],

  left: sidebar,

  right: [Component.DesktopOnly(Component.TableOfContents()), Component.Backlinks()],
}

// components for pages that display lists of pages (e.g. tags or folders)
export const defaultListPageLayout: PageLayout = {
  beforeBody: [breadcrumbs, ArchiveTitle],
  left: sidebar,

  right: [],
}
