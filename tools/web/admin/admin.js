import { startEditor } from "./editor.js"

async function api(action, { query, data, signal } = {}) {
  const params = new URLSearchParams({ action, ...query })
  const response = await fetch("/api/admin?" + params, {
    signal,
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(result.error ?? "관리자 요청에 실패했습니다.")
    error.status = response.status
    error.kind = result.kind
    error.issue = result.issue
    throw error
  }
  return result
}

startEditor(api)
