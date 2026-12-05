import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { visit } from "unist-util-visit"
import { parser } from "./markdown.mjs"
import { CmsError, ContentValidationError, safeSha } from "./cms-error.mjs"
import { commitPublication, images, planPublication } from "./content.mjs"
import { productionTarget } from "./targets.mjs"

const lifetime = 5 * 60 * 1000
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")
const approvalPattern = /^([1-9][0-9]{0,15})\.([a-f0-9]{64})\.([a-f0-9]{64})$/
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))

function invalid(message) {
  throw new ContentValidationError(400, message)
}

function stale() {
  throw new CmsError(409, "공개 발행 계획이 변경되었거나 만료되었습니다. 다시 검토하세요.")
}

// Rewrite only parsed image destinations and image reference definitions.
// Never replace matching strings in code examples, prose or image labels.
export function publicDraftInput(draft) {
  if (draft.visibility !== "private" || !Array.isArray(draft.attachments))
    invalid("저장된 비공개 글을 선택하세요.")
  if (typeof draft.slug !== "string" || !/^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug))
    invalid("공개 발행에 사용할 URL 이름을 입력하세요.")

  const assets = images(
    { images: draft.attachments.map((asset) => asset.bytes) },
    "content/" + draft.slug + ".md",
  )
  const mapping = new Map(assets.map((asset) => ["./media/" + asset.path.split("/").at(-1), asset]))
  if (
    mapping.size !== draft.attachments.length ||
    draft.attachments.some((asset) => mapping.get(asset.relative)?.bytes !== asset.bytes)
  )
    invalid("비공개 첨부파일의 경로 또는 내용이 일치하지 않습니다.")

  const markdown = draft.markdown
  const tree = parser.parse(markdown)
  const identifiers = new Set()
  const used = new Set()
  const edits = []
  visit(tree, "imageReference", (node) => identifiers.add(node.identifier))

  visit(tree, (node) => {
    if (typeof node.url !== "string") return
    let decoded
    try {
      decoded = decodeURIComponent(node.url)
    } catch {
      invalid("첨부파일의 URL 표기를 확인하세요.")
    }
    const localMedia = /^(?:\.\.?\/)*media\//i.test(decoded)
    if (!localMedia) return

    const asset = mapping.get(node.url)
    if (
      !asset ||
      !(node.type === "image" || (node.type === "definition" && identifiers.has(node.identifier)))
    )
      invalid("비공개 첨부파일은 정확한 이미지 경로로 참조하세요.")

    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (!Number.isInteger(start) || !Number.isInteger(end)) invalid("첨부파일 위치를 확인하세요.")
    const source = markdown.slice(start, end)
    const offset = source.indexOf(node.url)
    if (offset < 0 || source.indexOf(node.url, offset + node.url.length) !== -1)
      invalid("첨부파일 주소가 모호합니다. 이미지 주소를 다시 입력하세요.")

    edits.push({
      start: start + offset,
      end: start + offset + node.url.length,
      url: asset.relative,
    })
    used.add(node.url)
  })

  if (used.size !== mapping.size)
    invalid("사용하지 않은 비공개 첨부파일을 제거하거나 본문에서 참조하세요.")

  let body = markdown
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    body = body.slice(0, edit.start) + edit.url + body.slice(edit.end)
  }
  return {
    visibility: "public",
    category: draft.category,
    subcategory: draft.subcategory,
    slug: draft.slug,
    title: draft.title,
    tags: draft.tags,
    metadata: draft.metadata,
    markdown: body,
    images: assets.map((asset) => asset.bytes),
  }
}

function describe(plan) {
  const assets = plan.assets
    .map((asset) => ({
      path: asset.path,
      relative: asset.relative,
      size: asset.size,
      sha256: digest(Buffer.from(asset.bytes, "base64")),
    }))
    .sort((a, b) => a.path.localeCompare(b.path))
  return {
    base: safeSha(plan.snapshot.head),
    tree: safeSha(plan.snapshot.tree),
    path: plan.path,
    route: plan.route,
    aliases: [...plan.aliases].sort(),
    markdown: plan.raw,
    assets,
    additions: plan.additions.map((asset) => asset.path).sort(),
  }
}

// Construct this service only after both administrator sessions have passed
// verification. The caller supplies server-side context, never request values.
export function privatePublication({ drafts, publicApi, key, actor, binding, now = Date.now }) {
  if (
    !Buffer.isBuffer(key) ||
    key.length !== 32 ||
    !Number.isSafeInteger(actor) ||
    actor <= 0 ||
    typeof binding !== "string" ||
    !/^[a-f0-9]{64}$/.test(binding)
  )
    throw new CmsError(403, "공개 발행 승인 설정을 확인하세요.")

  const readOnly = (path, method = "GET", data) => {
    if (method !== "GET" || data !== undefined)
      throw new CmsError(403, "공개 발행 계획에서는 읽기만 허용합니다.")
    return publicApi(path, method)
  }

  function signature(issued, hash) {
    return createHmac("sha256", key)
      .update(JSON.stringify(["private-publication-v1", actor, binding, issued, hash]))
      .digest("hex")
  }

  async function preparePlan(input, issued) {
    const revision = safeSha(input.privateRevision)
    const draft = await drafts.open(input.privateId)
    if (draft.privateId !== input.privateId || draft.privateRevision !== revision) stale()
    const candidate = publicDraftInput(draft)
    const plan = await planPublication(readOnly, candidate, issued, productionTarget)
    if (plan.expectedRevision !== null || plan.assets.length !== candidate.images.length)
      invalid("새 공개 글의 본문과 첨부파일을 모두 검토하세요.")
    const preview = describe(plan)
    const hash = digest(JSON.stringify([draft.privateId, revision, preview]))
    return { plan, preview, hash }
  }

  async function prepare(input) {
    const issued = now()
    if (!Number.isSafeInteger(issued) || issued <= 0) stale()
    const { preview, hash } = await preparePlan(input, issued)
    return {
      ...preview,
      privateId: input.privateId,
      privateRevision: input.privateRevision,
      approval: [issued, hash, signature(issued, hash)].join("."),
      expiresAt: issued + lifetime,
    }
  }

  async function publish(input) {
    if (input.confirmPublic !== true) invalid("공개 GitHub 저장을 명시적으로 승인하세요.")
    const match = typeof input.approval === "string" && approvalPattern.exec(input.approval)
    if (!match) stale()
    const issued = Number(match[1])
    const hash = match[2]
    const time = now()
    if (
      !Number.isSafeInteger(issued) ||
      !Number.isSafeInteger(time) ||
      issued > time ||
      time >= issued + lifetime ||
      !equal(match[3], signature(issued, hash))
    )
      stale()

    const prepared = await preparePlan(input, issued)
    if (!equal(hash, prepared.hash) || now() >= issued + lifetime) stale()
    // No private ID, approval token or private history is passed to public Git.
    // Existing review creation deduplicates identical tree and parent pairs.
    return commitPublication(publicApi, productionTarget, prepared.plan)
  }

  return { prepare, publish }
}
