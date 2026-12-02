export type ContentSource = {
  id: string
  name: string
  description: string
  repository: string
  repositoryId: number
  branches: { preview: string; production: string }
  root: string
  urlPrefix: string
  order: number
  enabled: boolean
  publish: boolean
  access: "read" | "edit"
}

export type ContentCategory = {
  id: string
  name: string
  description: string
  sourceId: string
  parentId: string | null
  path: string
  urlPath: string
  order: number
  enabled: boolean
  nav: boolean
}

export type ContentRegistry = {
  version: 1
  sources: ContentSource[]
  categories: ContentCategory[]
}

export const registryPath: "content-registry.json"
export const registry: ContentRegistry
export function validRoute(value: unknown, empty?: boolean): value is string
export function sourceForFile(config: ContentRegistry, file: unknown): ContentSource | null
export function categoryForFile(
  config: ContentRegistry,
  file: string,
  categoryId?: string | null,
): ContentCategory | null
export function isCategoryVisible(config: ContentRegistry, category: ContentCategory): boolean
export function publicationPath(
  config: ContentRegistry,
  file: string,
  metadata?: { permalink?: string | null },
): string
export function validateRegistry(config: unknown): ContentRegistry
export function parseRegistry(input: unknown): ContentRegistry
