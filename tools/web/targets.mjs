export const repository = "pachylab/blog"
export const repositoryId = 1247492506
export const gitRoot = "/repos/" + repository
export const pagesOrigin = "https://pachylab.github.io"

const previewOrigin = "https://pachylab-blog-preview-git-codex-mvp-pachylab.vercel.app"
const legacyAdminOrigin = "https://pachylab-blog-preview.vercel.app"
const productionOrigin = "https://blog.pachylab.com"
export const previewTarget = Object.freeze({
  mode: "preview",
  branch: "codex/mvp",
  adminOrigin: previewOrigin,
  blogOrigin: previewOrigin,
  workflow: "mvp-verify.yml",
})
export const productionTarget = Object.freeze({
  mode: "production",
  branch: "v4",
  adminOrigin: productionOrigin,
  legacyAdminOrigin,
  blogOrigin: productionOrigin,
  workflow: "deploy.yaml",
})

export function deploymentTarget(env) {
  const mode = env.PACHYLAB_CMS_MODE
  if (mode === "production" || env.VERCEL_ENV === "production") {
    return mode === "production" &&
      env.VERCEL_ENV === "production" &&
      env.VERCEL_GIT_COMMIT_REF === productionTarget.branch
      ? productionTarget
      : null
  }
  if (mode && mode !== "preview") return null
  if (env.VERCEL_GIT_COMMIT_REF && env.VERCEL_GIT_COMMIT_REF !== previewTarget.branch) return null
  return previewTarget
}
