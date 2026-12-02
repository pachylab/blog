import { execFile as run } from "node:child_process"
import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { gzipSync, gunzipSync } from "node:zlib"
import { registry, sourceForFile } from "./registry.mjs"

const execFile = promisify(run)
const shaPattern = /^[a-f0-9]{40}$/
const keyPattern = /^[A-Za-z0-9_-]{22}$/
const maxEncodedBytes = 32_000
const maxDecodedBytes = 128_000
const maxFiles = 2000

export const archiveDateKey = (path) =>
  createHash("sha256").update(path).digest().subarray(0, 16).toString("base64url")

function validSeconds(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000
}

export async function createArchiveDates(
  revision,
  { cwd = process.cwd(), config = registry } = {},
) {
  if (!shaPattern.test(revision)) throw new Error("Archive dates require an exact Git revision.")
  const git = async (...args) =>
    (
      await execFile("git", args, {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
      })
    ).stdout
  if ((await git("rev-parse", "--is-shallow-repository")).trim() !== "false") {
    throw new Error("Archive dates require complete Git history.")
  }
  const entries = await git("ls-tree", "-r", "-z", revision, "--", "content")
  const files = []
  for (const entry of entries.split("\0")) {
    const tab = entry.indexOf("\t")
    if (tab < 0 || !/^100(?:644|755) blob /.test(entry.slice(0, tab))) continue
    const path = entry.slice(tab + 1)
    if (!path.endsWith(".md")) continue
    const source = sourceForFile(config, path)
    if (source?.enabled && source.publish) files.push(path)
  }
  if (files.length > maxFiles) throw new Error("Too many archive date entries.")

  // Only current, admitted Markdown path digests and their last change dates are sent.
  const rows = new Map()
  for (let index = 0; index < files.length; index += 12) {
    const chunk = await Promise.all(
      files.slice(index, index + 12).map(async (path) => {
        let seconds
        try {
          seconds = Number(
            (
              await git("--literal-pathspecs", "log", "-1", "--format=%ct", revision, "--", path)
            ).trim(),
          )
        } catch {
          throw new Error("Git could not determine an archive date.")
        }
        if (!validSeconds(seconds)) throw new Error("Git returned an invalid archive date.")
        return [archiveDateKey(path), seconds]
      }),
    )
    for (const [key, date] of chunk) {
      if (rows.has(key)) throw new Error("Duplicate archive date key.")
      rows.set(key, date)
    }
  }
  const encoded = gzipSync(JSON.stringify({ revision, dates: [...rows] })).toString("base64url")
  if (encoded.length > maxEncodedBytes) throw new Error("Archive date metadata is too large.")
  return encoded
}

export function readArchiveDates(encoded, revision) {
  if (
    typeof encoded !== "string" ||
    encoded.length > maxEncodedBytes ||
    !/^[A-Za-z0-9_-]+$/.test(encoded)
  )
    throw new Error("Invalid archive date metadata.")
  let manifest
  try {
    manifest = JSON.parse(
      gunzipSync(Buffer.from(encoded, "base64url"), { maxOutputLength: maxDecodedBytes }).toString(
        "utf8",
      ),
    )
  } catch {
    throw new Error("Invalid archive date metadata.")
  }
  const { revision: saved, dates } = manifest ?? {}
  if (
    !shaPattern.test(revision) ||
    saved !== revision ||
    !Array.isArray(dates) ||
    dates.length > maxFiles
  ) {
    throw new Error("Archive dates do not match the build revision.")
  }
  const result = new Map()
  for (const row of dates) {
    if (
      !Array.isArray(row) ||
      row.length !== 2 ||
      typeof row[0] !== "string" ||
      !keyPattern.test(row[0]) ||
      !validSeconds(row[1]) ||
      result.has(row[0])
    )
      throw new Error("Invalid archive date entry.")
    result.set(row[0], row[1])
  }
  return result
}
