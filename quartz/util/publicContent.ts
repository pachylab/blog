import { categoryForFile, isCategoryVisible, registry } from "../../tools/content/registry.mjs"
import type { ContentCategory } from "../../tools/content/registry.mjs"
import { QuartzPluginData } from "../plugins/vfile"
import { repositoryContentPath, stagedContentOrigin } from "./contentProvenance"
import { FullSlug } from "./path"

const publishedCategories = registry.categories
  .filter((category) => isCategoryVisible(registry, category))
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))

export const publicCategories = publishedCategories.filter((category) => category.nav)
export const publicCategoryById = new Map(
  publishedCategories.map((category) => [category.id, category]),
)
export const categorySlug = (category: (typeof publishedCategories)[number]) =>
  (category.urlPath + "/index") as FullSlug
export const hiddenNavigation = registry.categories
  .filter((category) => !category.nav || !isCategoryVisible(registry, category))
  .map(categorySlug)

const bySlug = new Map(publicCategories.map((category) => [categorySlug(category), category]))
export const categoryAtSlug = (slug: FullSlug | undefined) => (slug ? bySlug.get(slug) : undefined)

export function categoryOf(file: QuartzPluginData) {
  const byRoute = categoryAtSlug(file.slug)
  if (byRoute) return byRoute
  const path = file.relativePath
  if (!path) return undefined
  const source = stagedContentOrigin(path)
  if (source) return source.categoryId ? publicCategoryById.get(source.categoryId) : undefined
  const configuredId = file.frontmatter?.categoryId ?? file.frontmatter?.category
  const repoPath = repositoryContentPath(path)
  if (!repoPath) return undefined
  const category = categoryForFile(
    registry,
    repoPath,
    typeof configuredId === "string" ? configuredId : undefined,
  )
  return category ? publicCategoryById.get(category.id) : undefined
}

export function categoryTrail(file: QuartzPluginData) {
  const route: ContentCategory[] = []
  for (
    let category = categoryOf(file);
    category;
    category = category.parentId ? publicCategoryById.get(category.parentId) : undefined
  ) {
    if (category.nav) route.unshift(category)
  }
  return route
}

export function archiveBreadcrumbs(file: QuartzPluginData, pages: QuartzPluginData[]) {
  if (!file.slug) return undefined
  const published = new Set(pages.map(({ slug }) => slug))
  const route = categoryTrail(file)
    .map((category) => ({ name: category.name, slug: categorySlug(category) }))
    .filter(({ slug }) => published.has(slug))
  if (!route.length) return undefined
  if (route.at(-1)?.slug !== file.slug) {
    route.push({ name: file.frontmatter?.title ?? file.slug, slug: file.slug })
  }
  return route
}

const typeLabels = new Map([
  ["concept", "개념"],
  ["technical-note", "기술 노트"],
  ["tutorial", "튜토리얼"],
  ["experiment", "실험"],
  ["paper-review", "논문 분석"],
  ["research-note", "연구 노트"],
  ["writeup", "Writeup"],
  ["project", "프로젝트"],
  ["journal", "일지"],
])

export function documentType(file: QuartzPluginData) {
  const type = file.frontmatter?.type
  return typeof type === "string" && typeLabels.has(type) ? type : undefined
}

export const documentTypeLabel = (type: string) => typeLabels.get(type) ?? type

export type PublicNavigationNode = {
  slug: FullSlug
  parentSlug: FullSlug | null
  title: string
  order: number
}

export const publicNavigation: PublicNavigationNode[] = publicCategories.map((category) => {
  const parent = category.parentId ? publicCategoryById.get(category.parentId) : undefined
  return {
    slug: categorySlug(category),
    parentSlug: parent?.nav ? categorySlug(parent) : null,
    title: category.name,
    order: category.order,
  }
})
