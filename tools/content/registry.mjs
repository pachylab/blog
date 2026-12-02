import defaults from "../../content-registry.json" with { type: "json" }
import { repository, repositoryId, previewTarget, productionTarget } from "../web/targets.mjs"

export const registryPath = "content-registry.json"
const identifier = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const excluded = new Set(["private", "templates", "meta", "_drafts", "samples", "malware-samples"])
const reserved = new Set([
  ...excluded,
  "media",
  "static",
  "tags",
  "admin",
  "api",
  "404",
  "index",
  "sitemap",
  "robots",
  "build-version",
])
const within = (file, root) => file === root || file.startsWith(root + "/")
const key = (value) => value.normalize("NFC").toLowerCase()
const validText = (value, max, required = true) =>
  typeof value === "string" &&
  value.length <= max &&
  (!required || value.trim().length > 0) &&
  !/[\u0000-\u001f\u007f]/.test(value)

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}

export function validRoute(value, empty = false) {
  if (empty && value === "") return true
  return (
    typeof value === "string" &&
    value.length <= 250 &&
    value
      .split("/")
      .every((part) => part.length <= 80 && identifier.test(part) && !reserved.has(part))
  )
}

function unique(rows, select, label) {
  const seen = new Set()
  for (const row of rows) {
    const value = select(row)
    requireValue(!seen.has(value), label + " 값이 중복됩니다.")
    seen.add(value)
  }
}

function validateItem(item) {
  requireValue(
    item && validText(item.id, 80) && identifier.test(item.id),
    "올바른 ID를 입력하세요.",
  )
  requireValue(
    validText(item.name, 100) && item.name === item.name.trim(),
    "표시 이름을 확인하세요.",
  )
  requireValue(validText(item.description, 500, false), "설명을 확인하세요.")
  requireValue(
    Number.isSafeInteger(item.order) && item.order >= 0 && typeof item.enabled === "boolean",
    "순서와 활성화 상태를 확인하세요.",
  )
}

function mostSpecific(rows, field, file) {
  let result = null
  for (const row of rows) {
    if (within(file, row[field]) && (!result || row[field].length > result[field].length))
      result = row
  }
  return result
}

export function sourceForFile(config, file) {
  if (
    typeof file !== "string" ||
    file.length > 600 ||
    /[\\:%?#\u0000-\u001f\u007f]/.test(file) ||
    file
      .split("/")
      .some(
        (part) =>
          !part ||
          excluded.has(key(part)) ||
          part.startsWith(".") ||
          part.endsWith(".") ||
          part.endsWith(" "),
      )
  )
    return null
  return mostSpecific(config.sources, "root", file)
}

export function categoryForFile(config, file, categoryId) {
  const source = sourceForFile(config, file)
  if (!source) return null
  if (categoryId !== undefined && categoryId !== null) {
    return config.categories.find((category) => category.id === categoryId) ?? null
  }
  return mostSpecific(
    config.categories.filter((category) => category.sourceId === source.id),
    "path",
    file,
  )
}

export function isCategoryVisible(config, category) {
  for (
    let current = category;
    current;
    current = config.categories.find((item) => item.id === current.parentId)
  ) {
    const source = config.sources.find((item) => item.id === current.sourceId)
    if (!current.enabled || !source?.enabled || !source.publish) return false
  }
  return true
}

export function publicationPath(config, file, metadata = {}) {
  const source = sourceForFile(config, file)
  requireValue(source && file !== source.root, "등록된 콘텐츠 경로를 선택하세요.")
  if (metadata.permalink != null) {
    const route = metadata.permalink
    const folder = typeof route === "string" && route.endsWith("/")
    requireValue(
      file.endsWith(".md") && validRoute(folder ? route.slice(0, -1) : route),
      "고정 공개 경로를 확인하세요.",
    )
    return folder ? route + "index.md" : route + ".md"
  }
  // The physical mapping remains stable when only logical membership changes.
  const category = categoryForFile(config, file)
  const prefix = category ? category.urlPath : source.urlPrefix
  const root = category ? category.path : source.root
  return [prefix, file.slice(root.length + 1)].filter(Boolean).join("/")
}

export function validateRegistry(config) {
  requireValue(
    config?.version === 1 &&
      Array.isArray(config.sources) &&
      config.sources.length > 0 &&
      config.sources.length <= 128 &&
      Array.isArray(config.categories) &&
      config.categories.length <= 1000,
    "콘텐츠 레지스트리 형식을 확인하세요.",
  )
  for (const source of config.sources) {
    validateItem(source)
    requireValue(
      source.repository === repository &&
        source.repositoryId === repositoryId &&
        source.branches?.preview === previewTarget.branch &&
        source.branches?.production === productionTarget.branch,
      "승인된 저장소와 브랜치만 사용할 수 있습니다.",
    )
    requireValue(
      validRoute(source.root) &&
        within(source.root, "content") &&
        validRoute(source.urlPrefix, true),
      "소스 루트와 URL prefix를 확인하세요.",
    )
    requireValue(
      ["read", "edit"].includes(source.access) && typeof source.publish === "boolean",
      "소스 접근 범위와 발행 설정을 확인하세요.",
    )
  }
  unique(config.sources, (row) => row.id, "소스 ID")
  unique(config.sources, (row) => row.root, "소스 폴더")
  unique(config.sources, (row) => row.urlPrefix, "소스 공개 경로")
  for (const item of config.categories) {
    validateItem(item)
    requireValue(
      validRoute(item.path) &&
        validRoute(item.urlPath) &&
        sourceForFile(config, item.path)?.id === item.sourceId,
      "분류 저장 경로와 소속 소스를 확인하세요.",
    )
    requireValue(
      typeof item.nav === "boolean" &&
        (item.parentId === null || config.categories.some((other) => other.id === item.parentId)),
      "상위 분류와 메뉴 설정을 확인하세요.",
    )
  }
  unique(config.categories, (row) => row.id, "분류 ID")
  unique(config.categories, (row) => row.path, "분류 폴더")
  unique(config.categories, (row) => row.urlPath, "분류 공개 경로")
  unique(
    config.categories,
    (row) => JSON.stringify([row.parentId, key(row.name)]),
    "같은 단계의 분류 이름",
  )
  const byId = new Map(config.categories.map((item) => [item.id, item]))
  const checked = new Set()
  for (const category of config.categories) {
    const parents = new Set()
    for (let item = category; item && !checked.has(item.id); item = byId.get(item.parentId)) {
      requireValue(!parents.has(item.id), "분류에 순환 관계가 있습니다.")
      parents.add(item.id)
    }
    for (const id of parents) checked.add(id)
  }
  return config
}

export const parseRegistry = (input) =>
  validateRegistry(typeof input === "string" ? JSON.parse(input) : input)
export const registry = validateRegistry(defaults)
