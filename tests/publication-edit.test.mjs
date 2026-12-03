import assert from "node:assert/strict"
import test from "node:test"
import { reconcileReview } from "../tools/web/admin/publication-edit.js"

const receipt = {
  sha: "a".repeat(40),
  path: "content/physical-ai/test-2.md",
  revision: "b".repeat(40),
  route: "/blog/physical-ai/test-2",
  review: 11,
  reviewRef: "codex/publish/auto/" + "c".repeat(64),
}
const merged = { state: "deploying", deployedSha: "d".repeat(40), reviewHeadSha: receipt.sha }
const draft = {
  path: null,
  slug: "test-2",
  title: "Edited title",
  markdown: "New edits\r\n",
  attachments: [{ bytes: "fixture", relative: "./media/test-2/image.png" }],
  localDraft: true,
  privateId: "original-private",
  privateRevision: "e".repeat(40),
}

test("merged review adopts the saved blob and path without losing later edits or attachments", () => {
  const next = reconcileReview(draft, receipt, { ...receipt }, merged)
  assert.equal(next.path, receipt.path)
  assert.equal(next.revision, receipt.revision)
  assert.equal(next.slug, "test-2")
  assert.equal(next.title, draft.title)
  assert.equal(next.markdown, draft.markdown)
  assert.deepEqual(next.attachments, draft.attachments)
  assert.equal(next.privateId, null)
  assert.equal(next.pendingReview, null)
  assert.equal(draft.path, null)
})

test("pending and unrelated reviews never rebind the editor", () => {
  assert.equal(reconcileReview(draft, receipt, receipt, { state: "autoMergePending" }), null)
  assert.equal(reconcileReview(draft, receipt, { ...receipt, review: 12 }, merged), null)
  assert.equal(reconcileReview(draft, null, receipt, merged), null)
  assert.equal(reconcileReview(draft, { ...receipt, revision: undefined }, receipt, merged), null)
})

test("a changed review head never advances the saved revision", () => {
  const old = { ...draft, path: receipt.path, revision: "f".repeat(40) }
  const status = { ...merged, reviewHeadSha: "9".repeat(40) }
  assert.deepEqual(reconcileReview(old, receipt, receipt, status), {
    ...old,
    pendingReview: null,
  })
  assert.equal(reconcileReview(old, receipt, receipt, { ...merged, reviewHeadSha: null }), null)
})

test("closed review keeps the original path, draft identity and edits for a retry", () => {
  const next = reconcileReview(draft, receipt, receipt, { state: "reviewClosed" })
  assert.deepEqual(next, { ...draft, pendingReview: null })
})

test("a merged withdrawal keeps the archived draft identity and advances the hidden revision", () => {
  const pending = { ...receipt, intent: "unpublish" }
  const next = reconcileReview(draft, pending, pending, merged)
  assert.equal(next.privateId, draft.privateId)
  assert.equal(next.privateRevision, draft.privateRevision)
  assert.equal(next.revision, receipt.revision)
  assert.equal(next.path, receipt.path)
})

test("an edit of an existing note advances only to the submitted revision", () => {
  const old = { ...draft, path: receipt.path, revision: "f".repeat(40) }
  const next = reconcileReview(old, receipt, receipt, { ...merged, state: "superseded" })
  assert.equal(next.path, old.path)
  assert.equal(next.revision, receipt.revision)
  assert.equal(next.markdown, old.markdown)
})
