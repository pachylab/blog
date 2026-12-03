const shaPattern = /^[a-f0-9]{40}$/

// A pending receipt belongs to one editor draft, not to every draft with that slug.
export function reconcileReview(draft, pending, receipt, status) {
  if (
    !pending?.review ||
    pending.sha !== receipt?.sha ||
    pending.path !== receipt.path ||
    pending.review !== receipt.review ||
    pending.reviewRef !== receipt.reviewRef ||
    !shaPattern.test(pending.revision ?? "")
  ) {
    return null
  }
  if (status.state === "reviewClosed" && !status.deployedSha) {
    return { ...draft, pendingReview: null, localDraft: true }
  }
  if (!shaPattern.test(status.deployedSha ?? "")) return null
  if (!shaPattern.test(status.reviewHeadSha ?? "")) return null
  if (status.reviewHeadSha !== pending.sha) {
    return { ...draft, pendingReview: null, localDraft: true }
  }
  return {
    ...draft,
    path: pending.path,
    slug: pending.path.split("/").at(-1).slice(0, -3),
    revision: pending.revision,
    route: pending.route,
    privateId: pending.intent === "unpublish" ? draft.privateId : null,
    privateRevision: pending.intent === "unpublish" ? draft.privateRevision : null,
    pendingReview: null,
  }
}
