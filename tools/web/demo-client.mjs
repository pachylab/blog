import { categoryForFile, sourceForFile } from "../content/registry.mjs"
import { validateAuthorMarkdown } from "../content/validate.mjs"
import { startEditor } from "./admin/editor.js"
import { renderMarkdown } from "./markdown.mjs"

const examples = [
  {
    path: "content/physical-ai/sensors/demo-sensor.md",
    category: "physical-ai/sensors",
    title: "센서 노트 예제",
    modified: "2026-01-02",
    tags: ["예제", "센서"],
    markdown: `## 측정 신호

센서 노이즈는 이동 평균으로 완화할 수 있습니다.

| 입력 | 처리 |
| --- | --- |
| 거리 | 이동 평균 |

$$
y = \\frac{1}{n} \\sum_{i=1}^{n} x_i
$$

\`\`\`python
mean = sum(samples) / len(samples)
\`\`\`

\`\`\`mermaid
flowchart LR
  A[센서] --> B[필터] --> C[제어기]
\`\`\`
`,
  },
  {
    path: "content/wiki/demo-note.md",
    category: "wiki",
    title: "Markdown 작성 예제",
    modified: "2026-01-01",
    tags: ["예제"],
    markdown: "## 작성 순서\n\n- 필요한 정보를 적습니다.\n- 편집기에서 표시를 확인합니다.\n",
  },
]
const localAttachments = new Map()
const config = JSON.parse(document.getElementById("demo-content-config").textContent)
const templateKey = "pachylab-demo-v2:templates"
function demoCatalog() {
  let saved
  try {
    saved = JSON.parse(sessionStorage.getItem(templateKey))
  } catch {
    // Browsers that block storage can still open the built-in examples.
  }
  return {
    ...config,
    templateRevision: saved?.revision ?? null,
    overrides: saved?.templates ?? {},
    researchTemplates: { ...config.researchTemplates, ...saved?.templates },
  }
}

async function demoApi(action, { query, data } = {}) {
  if (action === "registry") return demoCatalog()
  if (action === "template") {
    const current = demoCatalog()
    if (!config.documentTypes.includes(data.type)) throw new Error("템플릿 유형을 선택하세요.")
    if (data.expectedRevision !== current.templateRevision) {
      const error = new Error("이 탭에 저장된 템플릿이 바뀌었습니다.")
      error.status = 409
      throw error
    }
    const revision = crypto.randomUUID()
    validateAuthorMarkdown(data.body, { file: data.type })
    const templates = {
      ...current.overrides,
      [data.type]: { title: data.title, body: data.body },
    }
    try {
      sessionStorage.setItem(templateKey, JSON.stringify({ revision, templates }))
    } catch {
      throw new Error(
        "이 탭의 브라우저 저장소에 템플릿을 저장하지 못했습니다. 입력한 내용은 그대로 있습니다.",
      )
    }
    return {
      templateRevision: revision,
      researchTemplates: { ...config.researchTemplates, ...templates },
    }
  }
  if (action === "sample") return examples[0]
  if (action === "notes") {
    const search = query.q.toLocaleLowerCase("ko")
    return examples
      .filter((entry) =>
        (entry.title + "\n" + entry.path + "\n" + entry.markdown)
          .toLocaleLowerCase("ko")
          .includes(search),
      )
      .map(({ path, category, title, modified, tags }) => {
        const classification = categoryForFile(config.registry, path)
        return {
          path,
          category,
          title,
          modified,
          tags,
          categoryId: classification?.id,
          categoryLabel: classification?.name,
          sourceId: sourceForFile(config.registry, path)?.id,
        }
      })
  }
  if (action === "note") return examples.find((example) => example.path === query.path)
  if (action === "attach") {
    const post = data.path?.split("/").at(-1).slice(0, -3) ?? data.slug
    if (!post || !/^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post)) {
      throw new Error("이미지를 추가하기 전에 영문 URL 이름을 입력하세요.")
    }
    const asset = await image(data.bytes)
    return { relative: "./media/" + post + "/" + asset.name }
  }
  if (action === "preview") {
    if (new TextEncoder().encode(data.markdown).length > 250_000) {
      throw new Error("Markdown은 250 KB까지 입력할 수 있습니다.")
    }
    const post = data.path?.split("/").at(-1).slice(0, -3) ?? data.slug
    const attachments = new Map()
    for (const bytes of data.images) {
      const asset = await image(bytes)
      attachments.set("./media/" + post + "/" + asset.name, asset)
    }
    return renderMarkdown(data.markdown, { attachments })
  }
  throw new Error("체험 화면에서는 저장 및 발행을 사용할 수 없습니다.")
}

async function image(bytes) {
  if (localAttachments.has(bytes)) return localAttachments.get(bytes)
  const content = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0))
  const signature = new TextDecoder("latin1").decode(content.subarray(0, 12))
  let ext
  if (content[0] === 0x89 && signature.slice(1, 8) === "PNG\r\n\x1a\n") ext = "png"
  else if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) ext = "jpg"
  else if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) ext = "gif"
  else if (signature.startsWith("RIFF") && signature.slice(8) === "WEBP") ext = "webp"
  else throw new Error("PNG, JPEG, GIF, WebP 이미지만 추가할 수 있습니다.")
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", content))
  const hex = Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  )
  const asset = { bytes, mime: "image/" + (ext === "jpg" ? "jpeg" : ext), name: hex + "." + ext }
  if (localAttachments.size >= 12) localAttachments.clear()
  localAttachments.set(bytes, asset)
  return asset
}

startEditor(demoApi, { demo: true })
