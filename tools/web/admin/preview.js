// This script runs in an opaque, sandboxed frame. The parent sends only rendered Markdown.
if (window.parent !== window) {
  const origin = new URL(location.href).origin
  const output = document.getElementById("rendered")
  let mermaidImport
  let revision = 0
  let pending = Promise.resolve()
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== origin) return
    if (event.data?.type === "preview-connect") {
      window.parent.postMessage({ type: "preview-ready" }, origin)
      return
    }
    if (event.data?.type !== "preview") return
    const { html } = event.data
    if (typeof html !== "string") return
    const version = ++revision
    output.innerHTML = html || "<p>Markdown을 입력하면 여기에 표시됩니다.</p>"
    const diagrams = [...output.querySelectorAll("pre > code.language-mermaid")].slice(0, 8)
    if (diagrams.length === 0) return
    pending = pending
      .then(async () => {
        if (version !== revision) return
        mermaidImport ??= import(origin + "/blog/static/mermaid/mermaid.esm.min.mjs")
        const { default: mermaid } = await mermaidImport
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          maxTextSize: 12000,
          maxEdges: 300,
        })
        for (const [index, diagram] of diagrams.entries()) {
          if (version !== revision) return
          const source = diagram.textContent
          if (!(await mermaid.parse(source, { suppressErrors: true }))) {
            diagram.parentElement.before(message("Mermaid 문법을 확인하세요."))
            continue
          }
          const { svg } = await mermaid.render("diagram-" + version + "-" + index, source)
          const figure = document.createElement("div")
          figure.className = "diagram"
          figure.innerHTML = svg
          diagram.parentElement?.replaceWith(figure)
        }
      })
      .catch(() => {
        if (version === revision) output.append(message("Mermaid 도표를 표시하지 못했습니다."))
      })
  })
  window.parent.postMessage({ type: "preview-ready" }, origin)
}

function message(text) {
  const paragraph = document.createElement("p")
  paragraph.textContent = text
  paragraph.role = "status"
  return paragraph
}
