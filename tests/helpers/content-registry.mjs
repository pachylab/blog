import { createHash } from "node:crypto"

// Synthetic repository state shared by isolated unit, Git API, and Chromium tests.
// An administrator may change all categories in the deployed registry at any time.
export function fixtureRegistry() {
  const source = {
    id: "blog",
    name: "Fixture Blog",
    description: "",
    order: 10,
    enabled: true,
    repository: "pachylab/blog",
    repositoryId: 1247492506,
    branches: { preview: "codex/mvp", production: "v4" },
    root: "content",
    urlPrefix: "",
    access: "edit",
    publish: true,
  }
  const category = (id, name, urlPath, order, parentId = null) => ({
    id,
    name,
    description: "",
    order,
    enabled: true,
    sourceId: source.id,
    nav: true,
    parentId,
    path: "content/" + urlPath,
    urlPath,
  })
  return {
    version: 1,
    sources: [source],
    categories: [
      category("physical-ai", "Physical AI", "physical-ai", 10),
      category("security", "Security", "wiki/security", 20),
      category("wiki", "Knowledge Base", "wiki", 30),
      category("journal", "Journal", "journal", 40),
      category("projects", "Projects", "projects", 50),
      category("pwn", "System Hacking", "wiki/security/pwn", 10, "security"),
      category("re", "Reverse Engineering", "wiki/security/re", 20, "security"),
    ],
  }
}

export function fixtureRegistryBlob(config = fixtureRegistry()) {
  const bytes = Buffer.from(JSON.stringify(config))
  const sha = createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex")
  return {
    entry: { path: "content-registry.json", type: "blob", mode: "100644", sha, size: bytes.length },
    blob: { encoding: "base64", content: bytes.toString("base64") },
  }
}
