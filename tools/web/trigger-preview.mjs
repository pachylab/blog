const hook = process.env.PACHYLAB_PREVIEW_DEPLOY_HOOK
if (hook) {
  let supported = false
  try {
    const address = new URL(hook)
    supported =
      address.origin === "https://api.vercel.com" &&
      !address.username &&
      !address.password &&
      !address.search &&
      !address.hash &&
      /^\/v1\/integrations\/deploy\/prj_DmUCWr2Teq6TRdkz58S4eSVrC4CE\/[A-Za-z0-9_-]+$/.test(
        address.pathname,
      )
  } catch {
    // Avoid printing the deployment hook.
  }
  if (!supported || process.env.GITHUB_REF !== "refs/heads/codex/mvp") {
    throw new Error("Invalid preview project or GitHub branch for the deploy hook.")
  }
  let response
  try {
    response = await fetch(hook, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error("Preview deploy hook could not be reached.")
  }
  if (!response.ok) throw new Error("Preview deploy hook failed with HTTP " + response.status)
  console.log("Requested the isolated preview deployment.")
}
