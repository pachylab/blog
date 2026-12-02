import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export const autoReviewPrefix = "codex/publish/auto/"
export const autoReviewPattern = /^codex\/publish\/auto\/[a-f0-9]{64}$/
const shaPattern = /^[a-f0-9]{40}$/
const blocked = new Set(["private", "templates", "meta", "_drafts", "media"])

export function reviewKey(change) {
  return createHash("sha256").update(JSON.stringify(change)).digest("hex")
}

export function publicationFiles(note, files) {
  if (
    typeof note !== "string" ||
    !note.startsWith("content/") ||
    !note.endsWith(".md") ||
    note.length > 300 ||
    !Array.isArray(files) ||
    files.length < 1 ||
    files.length > 13
  ) {
    return false
  }
  const parts = note.slice("content/".length, -3).split("/")
  if (
    !parts.every(
      (part) =>
        /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._-]*$/u.test(part) &&
        !part.endsWith(" ") &&
        !part.endsWith(".") &&
        !blocked.has(part.toLowerCase()),
    )
  ) {
    return false
  }
  const stem = parts.pop()
  const media = ["content", ...parts, "media", stem, ""].join("/")
  const names = new Set()
  let found = false
  for (const file of files) {
    const { path, status, mode } = file
    if (typeof path !== "string" || names.has(path) || mode !== "100644") return false
    names.add(path)
    if (path === note) {
      if (!["added", "modified"].includes(status)) return false
      found = true
    } else if (
      status !== "added" ||
      !path.startsWith(media) ||
      !/^[a-f0-9]{32}\.(?:png|jpg|gif|webp)$/.test(path.slice(media.length))
    ) {
      return false
    }
  }
  return found
}

export function scopeFromGit(base, head, ref, git) {
  if (!shaPattern.test(base) || !shaPattern.test(head) || !autoReviewPattern.test(ref))
    return false
  const [commit, ...parents] = git("rev-list", "--parents", "-n", "1", head).trim().split(" ")
  if (commit !== head || parents.length !== 1 || parents[0] !== base) return false
  const tree = git("show", "-s", "--format=%T", head).trim()
  const message = git("show", "-s", "--format=%B", head).replace(/\n+$/, "")
  if (!shaPattern.test(tree) || !message.startsWith("Publish ")) return false
  const note = "content/" + message.slice("Publish ".length)
  if (ref !== autoReviewPrefix + reviewKey({ message, tree, parents })) return false
  const raw = git("diff", "--name-status", "--no-renames", "-z", base, head, "--")
  const tokens = raw.split("\0")
  if (tokens.pop() !== "" || tokens.length % 2 !== 0) return false
  const files = []
  for (let i = 0; i < tokens.length; i += 2) {
    const [status, path] = tokens.slice(i, i + 2)
    const entry = git("--literal-pathspecs", "ls-tree", "-z", head, "--", path)
    const match = /^(100644) blob [a-f0-9]{40}\t([^\0]+)\0$/.exec(entry)
    if (!match || match[2] !== path || !["A", "M"].includes(status)) return false
    files.push({ path, status: status === "A" ? "added" : "modified", mode: match[1] })
  }
  return publicationFiles(note, files)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, head, ref] = process.argv.slice(2)
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 1024 * 1024 })
  if (!scopeFromGit(base, head, ref, git)) {
    console.error("Automatic publication requires an unchanged content-only CMS commit.")
    process.exitCode = 1
  } else console.log("Automatic publication scope verified.")
}
