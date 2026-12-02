import { QuartzComponent, QuartzComponentProps } from "./types"
import { QuartzPluginData } from "../plugins/vfile"
import { FullSlug, isFolderPath, resolveRelative } from "../util/path"
import { byDateAndAlphabetical } from "./PageList"
import { categoryOf } from "../util/publicContent"

export function isBlogPost(file: QuartzPluginData): file is QuartzPluginData & { slug: FullSlug } {
  return Boolean(
    file.slug?.includes("/") &&
    !isFolderPath(file.slug) &&
    file.frontmatter?.listing !== true &&
    file.frontmatter?.listEntry !== true &&
    file.frontmatter?.draft !== true &&
    file.frontmatter?.draft !== "true",
  )
}

const parent = (slug: FullSlug) => slug.slice(0, slug.lastIndexOf("/"))
const seriesOf = (file: QuartzPluginData) => {
  const value = file.frontmatter?.series
  return typeof value === "string" ? value.trim() : ""
}
const seriesOrder = (file: QuartzPluginData) => {
  const value = file.frontmatter?.seriesOrder
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : Number.MAX_SAFE_INTEGER
}

const PostNavigation: QuartzComponent = ({ allFiles, cfg, fileData }: QuartzComponentProps) => {
  if (!isBlogPost(fileData)) return null

  const slug = fileData.slug
  const folder = parent(slug)
  const posts = allFiles.filter(isBlogPost)
  const sort = byDateAndAlphabetical(cfg)
  const order: typeof sort = (a, b) => sort(a, b) || a.slug!.localeCompare(b.slug!)
  const category = categoryOf(fileData)
  const series = seriesOf(fileData)
  const seriesPosts = series
    ? posts
        .filter((post) => seriesOf(post) === series)
        .sort((a, b) => seriesOrder(a) - seriesOrder(b) || order(b, a))
    : []
  const seriesIndex = seriesPosts.findIndex((post) => post.slug === slug)
  const siblings = posts
    .filter((post) =>
      category
        ? categoryOf(post)?.id === category.id
        : post.slug.split("/")[0] === slug.split("/")[0],
    )
    .sort(order)
  const index = siblings.findIndex((post) => post.slug === slug)
  if (index < 0) return null

  const newer = seriesPosts.length > 1 ? seriesPosts[seriesIndex + 1] : siblings[index - 1]
  const older = seriesPosts.length > 1 ? seriesPosts[seriesIndex - 1] : siblings[index + 1]
  const tags = new Set(fileData.frontmatter?.tags)
  const related = posts
    .filter((post) => ![slug, older?.slug, newer?.slug].includes(post.slug))
    .map((post) => ({
      post,
      score:
        2 * (post.frontmatter?.tags?.filter((tag) => tags.has(tag)).length ?? 0) +
        Number(!!category && categoryOf(post)?.id === category.id) +
        Number(parent(post.slug) === folder),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || order(a.post, b.post))
    .slice(0, 3)

  if (!newer && !older && !related.length && seriesPosts.length < 2) return null

  return (
    <nav class="post-navigation" aria-label="게시글 이동">
      {seriesPosts.length > 1 && (
        <section class="research-series">
          <h2>{series}</h2>
          <ol>
            {seriesPosts.map((post) => (
              <li key={post.slug}>
                {post.slug === slug ? (
                  <strong aria-current="page">{post.frontmatter?.title}</strong>
                ) : (
                  <a class="internal" href={resolveRelative(slug, post.slug)}>
                    {post.frontmatter?.title}
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {(older || newer) && (
        <div class="post-neighbors">
          {older && (
            <a class="internal" rel="prev" href={resolveRelative(slug, older.slug)}>
              <span>이전 글</span>
              {older.frontmatter?.title}
            </a>
          )}
          {newer && (
            <a class="internal" rel="next" href={resolveRelative(slug, newer.slug)}>
              <span>다음 글</span>
              {newer.frontmatter?.title}
            </a>
          )}
        </div>
      )}
      {related.length > 0 && (
        <section>
          <h2>관련 게시글</h2>
          <ul>
            {related.map(({ post }) => (
              <li key={post.slug}>
                <a class="internal" href={resolveRelative(slug, post.slug)}>
                  {post.frontmatter?.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </nav>
  )
}

PostNavigation.css = `
.post-navigation {
  border-top: 1px solid var(--lightgray);
  margin-top: 2rem;
  padding-top: 1rem;
}
.post-neighbors {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}
.post-neighbors > a {
  flex: 1 1 12rem;
  padding: 0.65rem 0.8rem;
  border: 1px solid var(--lightgray);
  border-radius: 0.5rem;
}
.post-neighbors span {
  display: block;
  color: var(--darkgray);
  font-size: 0.85rem;
}
`

export default PostNavigation
