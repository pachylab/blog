import { createHash } from "node:crypto"
import { extname, basename, posix } from "node:path"
import { crc32 } from "node:zlib"
import { ContentIssue } from "./issue.mjs"

export const imageExtension = /\.(?:png|jpe?g|gif|webp)$/i
const maxAttachmentSize = 5 * 1024 * 1024
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex")

export function detectImageExtension(bytes) {
  if (bytes.subarray(0, 8).equals(pngHeader)) return "png"
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "jpg"
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "gif"
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP")
    return "webp"
  throw new ContentIssue("attachment-format", "PNG, JPEG, GIF 또는 WebP 파일을 선택하세요.")
}

function png(data) {
  if (data.length < 46 || !data.subarray(0, 8).equals(pngHeader)) return false
  let image = false
  for (let index = 8; index + 12 <= data.length; ) {
    const length = data.readUInt32BE(index)
    const end = index + 8 + length
    if (end + 4 > data.length) return false
    const type = data.toString("ascii", index + 4, index + 8)
    if (crc32(data.subarray(index + 4, end)) !== data.readUInt32BE(end)) return false
    if (
      index === 8 &&
      (type !== "IHDR" || length !== 13 || !data.readUInt32BE(16) || !data.readUInt32BE(20))
    )
      return false
    if (type === "IDAT" && length > 0) image = true
    if (type === "IEND") return image && length === 0 && end + 4 === data.length
    index = end + 4
  }
  return false
}

function jpeg(data) {
  if (data.length < 12 || data.readUInt16BE(0) !== 0xffd8) return false
  let dimensions = false
  let scan = false
  for (let offset = 2; offset + 1 < data.length; ) {
    if (data[offset++] !== 0xff) return false
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (marker === 0xd9) return dimensions && scan && offset === data.length
    if (offset + 2 > data.length) return false
    const length = data.readUInt16BE(offset)
    if (marker === 0 || length < 2 || offset + length > data.length) return false
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8 || !data.readUInt16BE(offset + 3) || !data.readUInt16BE(offset + 5))
        return false
      dimensions = true
    }
    offset += length
    if (marker === 0xda) {
      scan = true
      while (offset + 1 < data.length) {
        if (data[offset] !== 0xff) offset++
        else if (data[offset + 1] === 0 || (data[offset + 1] >= 0xd0 && data[offset + 1] <= 0xd7))
          offset += 2
        else break
      }
    }
  }
  return false
}

function gif(data) {
  if (
    data.length < 14 ||
    !["GIF87a", "GIF89a"].includes(data.toString("ascii", 0, 6)) ||
    !data.readUInt16LE(6) ||
    !data.readUInt16LE(8)
  )
    return false
  const palette = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
  let offset = 13 + palette(data[10])
  let image = false
  while (offset < data.length) {
    const type = data[offset++]
    if (type === 0x3b) return image && offset === data.length
    if (type === 0x21) offset++
    else if (type === 0x2c && offset + 9 < data.length) {
      if (!data.readUInt16LE(offset + 4) || !data.readUInt16LE(offset + 6)) return false
      offset += 10 + palette(data[offset + 8])
      image = true
    } else return false
    while (offset < data.length && data[offset] !== 0) offset += 1 + data[offset]
    if (offset >= data.length) return false
    offset++
  }
  return false
}

function webp(data) {
  if (
    data.length < 20 ||
    data.toString("ascii", 0, 4) !== "RIFF" ||
    data.readUInt32LE(4) + 8 !== data.length ||
    data.toString("ascii", 8, 12) !== "WEBP"
  )
    return false
  let image = false
  let offset = 12
  while (offset + 8 <= data.length) {
    const type = data.toString("ascii", offset, offset + 4)
    const size = data.readUInt32LE(offset + 4)
    const content = offset + 8
    if (content + size > data.length) return false
    if (offset === 12 && !["VP8 ", "VP8L", "VP8X"].includes(type)) return false
    if (
      type === "VP8 " &&
      size >= 10 &&
      data.subarray(content + 3, content + 6).equals(Buffer.from("9d012a", "hex"))
    )
      image = true
    if (type === "VP8L" && size >= 6 && data[content] === 0x2f) image = true
    if (type === "ANMF" && size >= 24) image = true
    offset = content + size + (size % 2)
  }
  return image && offset === data.length
}

const validators = { ".png": png, ".jpg": jpeg, ".jpeg": jpeg, ".gif": gif, ".webp": webp }

export function checkAttachmentSize(file, size) {
  if (!size || size > maxAttachmentSize) {
    throw new ContentIssue(
      "attachment-size",
      "첨부 이미지 크기를 확인하세요. 파일 한 개는 최대 5 MiB입니다.",
      { file, line: 1 },
    )
  }
}

export function checkAttachment(file, bytes) {
  const rule = (code, message) => new ContentIssue(code, message, { file, line: 1 })
  checkAttachmentSize(file, bytes.length)
  if (!validators[extname(file).toLowerCase()]?.(bytes)) {
    throw rule(
      "attachment-format",
      "PNG, JPEG, GIF, WebP 이미지의 실제 형식과 파일 확장자를 확인하세요.",
    )
  }
  // CMS-generated media names contain the first 128 bits of their content hash.
  const fingerprint = /^([a-f0-9]{32})\.[a-z]+$/i.exec(basename(file))?.[1]
  if (
    file.split(posix.sep).includes("media") &&
    fingerprint &&
    !createHash("sha256").update(bytes).digest("hex").startsWith(fingerprint.toLowerCase())
  ) {
    throw rule(
      "attachment-hash",
      "CMS 첨부 파일의 내용이 이름에 기록된 해시와 다릅니다. 이미지를 다시 첨부하세요.",
    )
  }
}
