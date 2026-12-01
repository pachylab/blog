import ArticleTitle from "./ArticleTitle"
import FolderContent from "./pages/FolderContent"
import { byDateAndAlphabetical } from "./PageList"
import { Date, getDate } from "./Date"
import { isBlogPost } from "./PostNavigation"
import RecentNotes from "./RecentNotes"
import { QuartzComponent } from "./types"
import { FullSlug, resolveRelative } from "../util/path"
import {
  categoryAtSlug,
  categoryOf,
  categorySlug,
  categoryTrail,
  documentType,
  documentTypeLabel,
  publicCategories,
} from "../util/publicContent"
import { repositoryContentPath, stagedContentOrigin } from "../util/contentProvenance"
import { registry } from "../../tools/content/registry.mjs"

const DefaultTitle = ArticleTitle()
const DefaultFolder = FolderContent()
const roots = publicCategories.filter(({ parentId }) => !parentId)
const about = "about" as FullSlug
const rss = "index.xml" as FullSlug
const github = "https://github.com/pachylab/blog"
const RecentResearch = RecentNotes({
  title: "최근 게시글",
  heading: "h2",
  limit: 10,
  filter: isBlogPost,
  empty: "아직 발행된 게시글이 없습니다.",
})

function categoryCards(
  from: FullSlug,
  categories: typeof publicCategories,
  published: Set<FullSlug | undefined>,
) {
  return (
    <ul class="research-cards">
      {categories
        .filter((category) => published.has(categorySlug(category)))
        .map((category) => (
          <li key={category.id}>
            <a class="research-card" href={resolveRelative(from, categorySlug(category))}>
              <strong>{category.name}</strong>
              {category.description && <span>{category.description}</span>}
            </a>
          </li>
        ))}
    </ul>
  )
}

export const ArchiveHome: QuartzComponent = (props) => {
  const { fileData, allFiles } = props
  if (fileData.slug !== "index") return null
  return (
    <section class="research-home" aria-labelledby="archive-title">
      <div class="research-intro">
        <h1 id="archive-title">{fileData.frontmatter?.title ?? "Pachylab Blog"}</h1>
        <p>
          로봇과 물리 환경을 잇는 시스템, 시스템 보안, 두 분야의 기반 지식을 연구하고 기록합니다.
        </p>
        <div class="research-utility">
          <a href={resolveRelative(fileData.slug, about)}>About</a>
          <a href={github}>GitHub</a>
          <a href={resolveRelative(fileData.slug, rss)}>RSS</a>
        </div>
      </div>
      <div class="research-domains">
        <h2>연구 분야</h2>
        {categoryCards(fileData.slug, roots, new Set(allFiles.map(({ slug }) => slug)))}
      </div>
      <div class="research-recent">
        <RecentResearch {...props} />
      </div>
    </section>
  )
}
ArchiveHome.css = RecentResearch.css

export const ArchiveHeader: QuartzComponent = ({ fileData, allFiles }) => {
  if (!fileData.slug || fileData.slug === "index") return null
  const from = fileData.slug
  const published = new Set(allFiles.map(({ slug }) => slug))
  const current = categoryTrail(fileData)[0]
  return (
    <nav class="research-nav" aria-label="연구 분야">
      {roots
        .filter((category) => published.has(categorySlug(category)))
        .map((category) => (
          <a
            key={category.id}
            href={resolveRelative(from, categorySlug(category))}
            aria-current={
              category.id === current?.id
                ? categorySlug(category) === from
                  ? "page"
                  : "location"
                : undefined
            }
          >
            {category.name}
          </a>
        ))}
      {published.has(about) && <a href={resolveRelative(from, about)}>About</a>}
    </nav>
  )
}

export const ArchiveTitle: QuartzComponent = (props) => {
  const { fileData } = props
  const category = categoryAtSlug(fileData.slug)
  if (!category) return <DefaultTitle {...props} />
  return (
    <DefaultTitle
      {...props}
      fileData={{
        ...fileData,
        frontmatter: { ...fileData.frontmatter, title: category.name },
      }}
    />
  )
}
ArchiveTitle.css = DefaultTitle.css

export const ArchiveFolderPage: QuartzComponent = (props) => {
  const { allFiles, cfg, fileData } = props
  const category = categoryAtSlug(fileData.slug)
  if (!category) return <DefaultFolder {...props} />
  const from = fileData.slug!
  const published = new Set(allFiles.map(({ slug }) => slug))
  const children = publicCategories.filter(
    (item) => item.parentId === category.id && published.has(categorySlug(item)),
  )
  const groups = new Map<string, typeof allFiles>()
  const posts = allFiles
    .filter(isBlogPost)
    .filter((post) => categoryOf(post)?.id === category.id)
    .sort(byDateAndAlphabetical(cfg))

  for (const post of posts) {
    const label = documentType(post)
    const name = label ? documentTypeLabel(label) : "게시글"
    const list = groups.get(name) ?? []
    list.push(post)
    groups.set(name, list)
  }

  return (
    <div class="popover-hint research-category">
      {(category.description || fileData.frontmatter?.description) && (
        <p class="research-lead">{category.description || fileData.frontmatter?.description}</p>
      )}
      {children.length > 0 && (
        <section>
          <h2>하위 분야</h2>
          {categoryCards(from, children, published)}
        </section>
      )}
      {[...groups].map(([name, members]) => (
        <section class="research-type" key={name}>
          <h2>{name}</h2>
          <ul>
            {members.map((post) => (
              <li key={post.slug}>
                <a class="internal" href={resolveRelative(from, post.slug!)}>
                  {post.frontmatter?.title}
                </a>
                {post.dates && <Date date={getDate(cfg, post)!} locale={cfg.locale} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!posts.length && !children.length && (
        <p class="research-empty">아직 발행된 게시글이 없습니다.</p>
      )}
    </div>
  )
}
ArchiveFolderPage.css = DefaultFolder.css

export const ResearchMeta: QuartzComponent = ({ fileData, allFiles }) => {
  if (!isBlogPost(fileData)) return null
  const category = categoryOf(fileData)
  const type = documentType(fileData)
  const frontmatter = fileData.frontmatter
  const series = typeof frontmatter?.series === "string" && frontmatter.series.trim()
  if (!category && !type && !series) return null
  const categoryPage = category?.nav && allFiles.some(({ slug }) => slug === categorySlug(category))
  return (
    <p class="research-meta">
      {category &&
        (categoryPage ? (
          <a href={resolveRelative(fileData.slug, categorySlug(category))}>{category.name}</a>
        ) : (
          <span>{category.name}</span>
        ))}
      {type && <span>{documentTypeLabel(type)}</span>}
      {series && <span>{series}</span>}
    </p>
  )
}

function referenceUrl(value: string) {
  if (!/^https?:\/\//i.test(value)) return undefined
  const url = URL.parse(value)
  return url && !url.username && !url.password ? url.href : undefined
}

export const ResearchSources: QuartzComponent = ({ fileData }) => {
  if (fileData.slug === "index") return null
  const references = fileData.frontmatter?.references
  const bibliography = Array.isArray(references)
    ? references.filter(
        (reference): reference is string => typeof reference === "string" && !!reference.trim(),
      )
    : []
  const from = fileData.relativePath
  const origin = stagedContentOrigin(from)
  const physicalPath = from && repositoryContentPath(from)
  const source = origin && registry.sources.find(({ id }) => id === origin.sourceId)
  const revision = origin?.revision
  const history =
    source && physicalPath && revision && /^[a-f0-9]{40}$/.test(revision)
      ? "https://github.com/" +
        source.repository +
        "/commits/" +
        revision +
        "/" +
        physicalPath.split("/").map(encodeURIComponent).join("/")
      : undefined
  if (!bibliography.length && !history) return null
  return (
    <div class="research-sources">
      {bibliography.length > 0 && (
        <section>
          <h2>참고자료</h2>
          <ol>
            {bibliography.map((reference, position) => {
              const href = referenceUrl(reference)
              return (
                <li id={`reference-${position + 1}`} key={position}>
                  {href ? <a href={href}>{reference}</a> : reference}
                </li>
              )
            })}
          </ol>
        </section>
      )}
      {history && (
        <a class="research-history" href={history}>
          GitHub에서 수정 이력 보기
        </a>
      )}
    </div>
  )
}
