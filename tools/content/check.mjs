import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { collectContent } from "./collect.mjs"
import { readCheckoutTemplates } from "./templates.mjs"

const output = await mkdtemp(join(tmpdir(), "pachylab-content-check-"))
try {
  await readCheckoutTemplates()
  const { files } = await collectContent({ output, revision: "validation" })
  console.log("검증된 Quartz 입력 파일 " + files.length + "개")
} finally {
  await rm(output, { recursive: true, force: true })
}
