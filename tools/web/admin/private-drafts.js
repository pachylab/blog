// Local-only drafts. No network operations or public Git references.
const databaseName = "pachylab-private-drafts-v1"

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "id" })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error("다른 탭에서 비공개 저장소를 사용 중입니다."))
  })
}

async function access(mode, action) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("drafts", mode)
      const request = action(tx.objectStore("drafts"))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error ?? request.error)
      tx.onabort = () => reject(tx.error ?? new Error("비공개 저장이 중단됐습니다."))
    })
  } finally {
    db.close()
  }
}

export const listPrivate = () => access("readonly", (store) => store.getAll())
export const deletePrivate = (id) => access("readwrite", (store) => store.delete(id))
export const savePrivate = (record) => access("readwrite", (store) => store.put(record))

export function privateRecord(data, attachments, id, now = Date.now()) {
  return {
    id,
    updated: now,
    data: { ...data, visibility: "private", images: undefined, attachments, privateId: id },
  }
}

// Match the CMS's content-addressed filename; the server validates bytes on publication.
export async function localImage(bytes, post, independent = false) {
  if (!independent && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post ?? "")) {
    throw new Error("이미지를 첨부하기 전에 URL 이름을 입력하세요.")
  }
  const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0))
  const text = new TextDecoder("latin1").decode(data.subarray(0, 12))
  let ext
  if (data[0] === 137 && text.slice(1, 8) === "PNG\r\n\x1a\n") ext = "png"
  else if (data[0] === 255 && data[1] === 216 && data[2] === 255) ext = "jpg"
  else if (/^GIF8[79]a/.test(text)) ext = "gif"
  else if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") ext = "webp"
  if (!ext || !data.length || data.length > 2_000_000) {
    throw new Error("2 MB 이하 PNG, JPEG, GIF, WebP 이미지를 선택하세요.")
  }
  const hash = await crypto.subtle.digest("SHA-256", data)
  const name = Array.from(new Uint8Array(hash).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
  const prefix = independent ? "./media/" : "./media/" + encodeURIComponent(post) + "/"
  return { relative: prefix + name + "." + ext }
}

export function rebaseAttachments(markdown, images, oldSlug, newSlug) {
  const from = "./media/" + encodeURIComponent(oldSlug) + "/"
  const to = "./media/" + encodeURIComponent(newSlug) + "/"
  const attachments = images.map((image) => {
    const relative = image.relative
    if (!relative?.startsWith(from)) throw new Error("기존 첨부 경로를 확인할 수 없습니다.")
    const next = to + relative.slice(from.length)
    markdown = markdown.replaceAll(relative, next)
    return { ...image, relative: next }
  })
  return { markdown, attachments }
}

export function privatePreview(markdown) {
  const escaped = markdown.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  return "<p>비공개 원문 미리보기 (서버 전송 없음)</p><pre>" + escaped + "</pre>"
}
