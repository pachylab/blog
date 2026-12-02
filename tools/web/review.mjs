import { autoReviewPattern, autoReviewPrefix, reviewKey } from "./auto-publish-scope.mjs"
import { CmsError, safeSha } from "./cms-error.mjs"
import { gitRoot, repository, repositoryId } from "./targets.mjs"

const reviewPrefix = "codex/publish/"
const reviewPattern = /^codex\/publish\/(?:auto\/)?[a-f0-9]{64}$/
const reviewUrl = (number) => "https://github.com/" + repository + "/pull/" + number

function matchesReview(pull, target, reviewRef) {
  return (
    pull.base?.ref === target.branch &&
    pull.base.repo?.id === repositoryId &&
    pull.head?.ref === reviewRef &&
    pull.head.repo?.id === repositoryId
  )
}

async function existingReview(api, target, reviewRef) {
  const query = new URLSearchParams({
    base: target.branch,
    head: repository.split("/")[0] + ":" + reviewRef,
    state: "all",
    per_page: "10",
  })
  const pulls = await api(gitRoot + "/pulls?" + query)
  return pulls.find((pull) => matchesReview(pull, target, reviewRef))
}

async function reviewHead(api, reviewRef) {
  try {
    return safeSha((await api(gitRoot + "/git/ref/heads/" + reviewRef)).object?.sha)
  } catch (error) {
    if (error.status !== 404) throw error
    return null
  }
}

function reviewRecord(pull, target, reviewRef) {
  if (
    !matchesReview(pull, target, reviewRef) ||
    !Number.isSafeInteger(pull.number) ||
    pull.number < 1
  ) {
    throw new CmsError(502, "운영 검토 요청의 저장소와 브랜치를 확인할 수 없습니다.")
  }
  return {
    sha: safeSha(pull.head.sha),
    review: pull.number,
    reviewRef,
    ...(pull.state === "closed" && !pull.merged_at && !pull.merged && { reviewClosed: true }),
  }
}

export async function requestReview(api, target, change, { automatic = false } = {}) {
  const ref = (automatic ? autoReviewPrefix : reviewPrefix) + reviewKey(change)
  const pending = await existingReview(api, target, ref)
  if (pending) return reviewRecord(pending, target, ref)

  let sha = await reviewHead(api, ref)
  if (!sha) {
    sha = safeSha((await api(gitRoot + "/git/commits", "POST", change)).sha)
    try {
      await api(gitRoot + "/git/refs", "POST", { ref: "refs/heads/" + ref, sha })
    } catch (error) {
      if (![409, 422].includes(error.status)) throw error
      sha = await reviewHead(api, ref)
      if (!sha) throw error
    }
  }
  const saved = await api(gitRoot + "/git/commits/" + sha)
  if (
    saved.tree?.sha !== change.tree ||
    saved.parents?.[0]?.sha !== change.parents[0] ||
    saved.parents?.length !== 1
  ) {
    throw new CmsError(409, "운영 검토 브랜치가 변경됐습니다. GitHub의 기존 요청을 확인하세요.")
  }
  try {
    const pull = await api(gitRoot + "/pulls", "POST", {
      head: ref,
      base: target.branch,
      title: change.message,
      body: "CMS 콘텐츠 발행 요청입니다. 글과 이미지를 검토하고 release-check 통과 후 병합하세요.",
    })
    return reviewRecord(pull, target, ref)
  } catch (error) {
    if (![409, 422].includes(error.status)) throw error
    const pull = await existingReview(api, target, ref)
    if (!pull) throw error
    return reviewRecord(pull, target, ref)
  }
}

export async function reviewStatus(api, target, number, ref) {
  if (!/^[1-9][0-9]{0,14}$/.test(number ?? "") || !reviewPattern.test(ref ?? "")) {
    throw new CmsError(400, "운영 검토 요청 번호가 올바르지 않습니다.")
  }
  const pull = await api(gitRoot + "/pulls/" + Number(number))
  if (!matchesReview(pull, target, ref) || pull.number !== Number(number)) {
    throw new CmsError(404, "블로그 운영 검토 요청을 찾을 수 없습니다.")
  }
  const review = reviewUrl(pull.number)
  if (pull.merged === true) {
    return { review, sha: safeSha(pull.merge_commit_sha), headSha: safeSha(pull.head.sha) }
  }
  if (pull.state !== "open") return { review, state: "reviewClosed" }
  if (autoReviewPattern.test(ref)) {
    if (pull.mergeable_state === "behind") return { review, state: "reviewBehind" }
    if (pull.auto_merge) return { review, state: "autoMergePending", sha: safeSha(pull.head.sha) }
  }
  return { review, state: "review" }
}
