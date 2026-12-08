import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { posix } from "node:path"
import { imageExtension } from "../content/attachments.mjs"
import { readContentMarkdown } from "../content/frontmatter.mjs"
import { publicationPath } from "../content/registry.mjs"
import { CmsError, safeSha } from "./cms-error.mjs"
import { publicNoteAliases, publicNoteUrl, requireWritableSource } from "./content.mjs"
import { inspectIncomingLinks } from "./online-structure.mjs"
import {
  archivedNoteToPrivateDraft,
  capturePublicArchive,
  savePublicArchive,
  verifyPublicArchive,
} from "./private-archive.mjs"
import { createGitContentStore } from "./git-content-store.mjs"
import { readRegistry } from "./registry-state.mjs"
import { reviewKey } from "./auto-publish-scope.mjs"
import { protectedPublication } from "./auto-publish.mjs"
import { gitRoot, productionTarget } from "./targets.mjs"

const ttl = 300_000
const digest = (data) => createHash("sha256").update(data).digest("hex")
const fail = (message) => {
  throw new CmsError(409, message)
}
const stale = () => fail("삭제 계획이 변경되었거나 만료되었습니다. 다시 검토하세요.")
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  /^[a-f0-9]{64}$/.test(a) &&
  /^[a-f0-9]{64}$/.test(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))

function candidateId(key, archive) {
  const value = createHmac("sha256", key)
    .update(
      JSON.stringify([
        "withdrawal-draft-v1",
        archive.source.path,
        archive.source.revision,
        archive.files.map(({ path, sha256 }) => [path, sha256]),
      ]),
    )
    .digest("hex")
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    "4" + value.slice(13, 16),
    "8" + value.slice(17, 20),
    value.slice(20, 32),
  ].join("-")
}

function mediaRoute(registry, path, data, asset) {
  const directory = posix.dirname(path)
  const projected = posix.join(
    posix.dirname(publicationPath(registry, path, data)),
    posix.relative(directory, asset),
  )
  const parts = projected
    .split("/")
    .map((part) =>
      encodeURIComponent(part.replace(/\s/g, "-").replace(/&/g, "-and-").replace(/%/g, "-percent")),
    )
  return "/blog/" + parts.join("/")
}

function publicRoutes(registry, archive) {
  const path = archive.source.path
  const original = archive.files.find((file) => file.path === path)
  const { data } = readContentMarkdown(original.bytes)
  if (data.draft === true || data.draft === "true")
    fail("이미 미발행 상태인 글은 별도의 마이그레이션을 사용하세요.")
  const route = publicNoteUrl(registry, path, data)
  const aliases = publicNoteAliases(registry, path, data)
  const media = archive.files
    .filter((file) => file.path !== path && imageExtension.test(file.path))
    .map((file) => mediaRoute(registry, path, data, file.path))
  return { route, aliases, routes: [...new Set([route, ...aliases, ...media])] }
}

function sameDraft(expected, actual) {
  const fields = ["privateId", "visibility", "title", "category", "subcategory", "slug", "markdown"]
  return (
    fields.every((field) => expected[field] === actual[field]) &&
    JSON.stringify(expected.tags) === JSON.stringify(actual.tags) &&
    JSON.stringify(expected.metadata) === JSON.stringify(actual.metadata) &&
    JSON.stringify([...expected.images].sort()) ===
      JSON.stringify(actual.attachments.map((asset) => asset.bytes).sort())
  )
}

async function ensureDraft(drafts, candidate, now) {
  let existing
  try {
    existing = await drafts.open(candidate.privateId)
  } catch (error) {
    if (error.status !== 404) throw error
  }
  if (!existing) {
    const saved = await drafts.save(candidate, now)
    existing = await drafts.open(candidate.privateId)
    if (existing.privateRevision !== saved.revision) stale()
  }
  if (!sameDraft(candidate, existing))
    fail("이전 비공개 전환 초안이 수정되었습니다. 기존 초안을 보존한 상태에서 중단했습니다.")
  return existing
}

// Preparation uses only the pinned public source and never writes either repository.
// A document that owns shared images cannot be removed until those references
// have been relocated: Quartz omits media whose owner document is missing.
export async function planWithdrawal(store, state, input, key, issued) {
  const archive = await capturePublicArchive(store, state, input.path, input.revision)
  requireWritableSource(state.registry, input.path)
  if (archive.files.some((file) => file.path !== input.path && !imageExtension.test(file.path)))
    fail("지원하지 않는 전용 파일이 있습니다. 먼저 별도 보관 및 참조를 정리하세요.")
  const { route, aliases, routes } = publicRoutes(state.registry, archive)
  const conflicts = []
  await inspectIncomingLinks(
    store,
    state,
    input.path,
    route,
    aliases,
    (item) => {
      conflicts.push(item)
    },
    archive.files.map((file) => file.path),
    routes,
  )
  if (conflicts.length)
    fail(
      "다른 문서가 이 글 또는 첨부파일을 참조합니다. 먼저 참조를 정리하세요: " +
        [...new Set(conflicts.map((item) => item.path))].slice(0, 5).join(", "),
    )
  const privateId = candidateId(key, archive)
  const candidate = archivedNoteToPrivateDraft(archive, privateId, issued)
  const files = archive.files.map(({ path, sha, sha256, size }) => ({ path, sha, sha256, size }))
  const plan = {
    source: archive.source,
    privateId,
    route,
    aliases,
    routes,
    files,
    draftHash: digest(JSON.stringify(candidate)),
  }
  return { plan, archive, candidate }
}

function signature(key, actor, binding, issued, hash) {
  return createHmac("sha256", key)
    .update(JSON.stringify(["withdrawal-v1", actor, binding, issued, hash]))
    .digest("hex")
}

// Public and private stores are separate server-side capabilities. No browser
// payload can supply raw files, a deletion path list, a private Git SHA or a repo.
export function privateWithdrawal({
  publicApi,
  privateStore,
  drafts,
  key,
  actor,
  binding,
  now = Date.now,
}) {
  if (
    !Buffer.isBuffer(key) ||
    key.length !== 32 ||
    !Number.isSafeInteger(actor) ||
    actor <= 0 ||
    typeof binding !== "string" ||
    !/^[a-f0-9]{64}$/.test(binding)
  )
    throw new CmsError(403, "비공개 전환 승인 설정을 확인하세요.")
  const readOnly = (path, method = "GET", data) => {
    if (method !== "GET" || data !== undefined)
      throw new CmsError(403, "삭제 계획에서는 읽기만 허용합니다.")
    return publicApi(path, method)
  }
  async function build(input, issued) {
    const store = createGitContentStore(readOnly, productionTarget)
    await store.ensureWritable()
    await requireStrictRules(readOnly)
    const state = await readRegistry(store)
    return { state, ...(await planWithdrawal(store, state, input, key, issued)) }
  }
  async function prepare(input) {
    const issued = now()
    if (!Number.isSafeInteger(issued) || issued <= 0) stale()
    const { plan } = await build(input, issued)
    const hash = digest(JSON.stringify(plan))
    return {
      ...plan,
      approval: [issued, hash, signature(key, actor, binding, issued, hash)].join("."),
      expiresAt: issued + ttl,
    }
  }

  async function withdraw(input) {
    if (input.confirmWithdrawal !== true)
      throw new CmsError(400, "공개 원문 삭제를 명시적으로 승인하세요.")
    const match =
      typeof input.approval === "string" &&
      /^([1-9][0-9]{0,15})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(input.approval)
    if (!match) stale()
    const issued = Number(match[1])
    const hash = match[2]
    if (
      !Number.isSafeInteger(issued) ||
      issued > now() ||
      now() >= issued + ttl ||
      !equal(match[3], signature(key, actor, binding, issued, hash))
    )
      stale()
    const { state, plan, archive, candidate } = await build(input, issued)
    if (!equal(hash, digest(JSON.stringify(plan))) || now() >= issued + ttl) stale()

    // Archive and editable copy must both exist and be read back before public
    // writes. Retry the same version without overwriting an edited private draft.
    const archived = await savePublicArchive(privateStore, archive)
    const saved = await ensureDraft(drafts, candidate, issued)
    await verifyPublicArchive(privateStore, archive, archived)
    const verified = await drafts.open(candidate.privateId)
    if (verified.privateRevision !== saved.privateRevision || !sameDraft(candidate, verified))
      stale()
    const store = createGitContentStore(publicApi, productionTarget)
    await store.ensureWritable()
    await requireStrictRules(readOnly)
    const live = await store.snapshot()
    if (live.head !== state.head || now() >= issued + ttl) stale()
    const files = plan.files.map(({ path }) => ({ path, mode: "100644", type: "blob", sha: null }))
    // Destructive publication uses a manual review, never automatic merging.
    const result = await store.commit(state, files, "Withdraw " + plan.source.path, {
      validateTree: (after) =>
        assertDeletion(
          state,
          after,
          files.map((file) => file.path),
        ),
    })
    const commit = await publicApi(gitRoot + "/git/commits/" + safeSha(result.sha))
    if (
      commit.parents?.length !== 1 ||
      commit.parents[0].sha !== state.head ||
      commit.message !== "Withdraw " + plan.source.path ||
      result.reviewRef !==
        "codex/publish/" +
          reviewKey({
            message: commit.message,
            tree: commit.tree?.sha,
            parents: [state.head],
          })
    )
      fail("삭제 검토 요청의 커밋을 확인하세요.")
    const after = await store.snapshotAt(result.sha)
    assertDeletion(
      state,
      after,
      plan.files.map(({ path }) => path),
    )
    return {
      ...result,
      path: plan.source.path,
      revision: plan.source.revision,
      route: plan.route,
      intent: "withdraw",
      privateId: candidate.privateId,
      privateRevision: verified.privateRevision,
      archiveId: archived.archiveId,
      archiveRevision: archived.archiveRevision,
      autoMerge: "manual",
    }
  }

  return { prepare, withdraw }
}

async function requireStrictRules(api) {
  const rules = await api(gitRoot + "/rules/branches/v4?per_page=100")
  if (!protectedPublication(rules)) fail("운영 브랜치의 필수 CI 및 보호 규칙을 확인하세요.")
}

function assertDeletion(before, after, paths) {
  const deleted = new Set(paths)
  const original = [...before.entries.values()].filter((entry) => entry.type !== "tree")
  const remaining = [...after.entries.values()].filter((entry) => entry.type !== "tree")
  if (
    !paths.length ||
    remaining.length !== original.length - deleted.size ||
    original.some((entry) => {
      const live = after.entries.get(entry.path)
      return deleted.has(entry.path)
        ? Boolean(live)
        : live?.sha !== entry.sha || live?.mode !== entry.mode || live?.type !== entry.type
    })
  )
    fail("검토 커밋에 예상하지 않은 파일 변경이 있습니다.")
}

// Resolve former routes from the immutable PR parent, not from browser input.
// Refuse to report success if any deleted source was restored on the live branch.
export async function withdrawnRoutes(api, input) {
  const store = createGitContentStore(api, productionTarget)
  const commit = await api(gitRoot + "/git/commits/" + safeSha(input.sha))
  if (
    commit.parents?.length !== 1 ||
    commit.message !== "Withdraw " + input.path ||
    input.reviewRef !==
      "codex/publish/" +
        reviewKey({
          message: commit.message,
          tree: commit.tree?.sha,
          parents: [commit.parents[0].sha],
        })
  )
    stale()
  const before = await readRegistry({
    ...store,
    snapshot: () => store.snapshotAt(commit.parents[0].sha),
  })
  const archive = await capturePublicArchive(store, before, input.path, input.revision)
  const after = await store.snapshotAt(input.sha)
  const paths = archive.files.map((file) => file.path)
  assertDeletion(before, after, paths)
  const current = await store.snapshot()
  if (paths.some((path) => current.entries.has(path))) stale()
  const { route, aliases, routes } = publicRoutes(before.registry, archive)
  const variants = [route, ...aliases].flatMap((address) =>
    address.endsWith("/") ? [address + "index.html"] : [address + ".html", address + "/"],
  )
  return [...new Set([...routes, ...variants])]
}
