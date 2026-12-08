import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { reviewImages } from "../tools/web/admin/private-publication-review.js"

function fixture() {
  const bytes = Buffer.from([71, 73, 70, 56, 57, 97])
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const name = sha256.slice(0, 32) + ".gif"
  const asset = {
    path: "content/physical-ai/media/example/" + name,
    sha256,
    size: bytes.length,
  }
  const attachment = { relative: "./media/" + name, bytes: bytes.toString("base64") }
  return { asset, attachment }
}

test("review images are displayed from the exact locally verified bytes", async () => {
  const { asset, attachment } = fixture()
  const [image] = await reviewImages({ assets: [asset] }, [attachment])
  assert.equal(image.src, "data:image/gif;base64," + attachment.bytes)
  assert.equal(image.sha256, asset.sha256)
  assert.equal(image.path, asset.path)
  assert.equal(image.size, asset.size)
})

test("review refuses altered, missing, duplicate or unexpected attachments", async () => {
  const { asset, attachment } = fixture()
  for (const [assets, attachments] of [
    [[asset], []],
    [[], [attachment]],
    [[asset], [{ ...attachment, bytes: Buffer.from("altered").toString("base64") }]],
    [[{ ...asset, size: asset.size + 1 }], [attachment]],
    [[{ ...asset, sha256: "0".repeat(64) }], [attachment]],
    [[{ ...asset, path: asset.path.replace(".gif", ".svg") }], [attachment]],
    [
      [asset, asset],
      [attachment, attachment],
    ],
  ]) {
    await assert.rejects(reviewImages({ assets }, attachments))
  }
})
