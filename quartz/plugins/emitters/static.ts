import { FilePath, QUARTZ, joinSegments } from "../../util/path"
import { QuartzEmitterPlugin } from "../types"
import fs from "fs"
import { glob } from "../../util/glob"
import { dirname } from "path"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)

export const Static: QuartzEmitterPlugin = () => ({
  name: "Static",
  async *emit({ argv, cfg }) {
    const staticPath = joinSegments(QUARTZ, "static")
    const fps = await glob("**", staticPath, cfg.configuration.ignorePatterns)
    const outputStaticPath = joinSegments(argv.output, "static")
    await fs.promises.mkdir(outputStaticPath, { recursive: true })
    for (const fp of fps) {
      const src = joinSegments(staticPath, fp) as FilePath
      const dest = joinSegments(outputStaticPath, fp) as FilePath
      await fs.promises.mkdir(dirname(dest), { recursive: true })
      await fs.promises.copyFile(src, dest)
      yield dest
    }

    if (cfg.plugins.transformers.some((plugin) => plugin.name === "Latex")) {
      const katexDist = dirname(require.resolve("katex"))
      const fonts = await fs.promises.readdir(joinSegments(katexDist, "fonts"))
      const files = [
        "katex.min.css",
        "contrib/copy-tex.min.js",
        ...fonts.map((name) => joinSegments("fonts", name)),
      ]
      for (const file of files) {
        const dest = joinSegments(outputStaticPath, "katex", file) as FilePath
        await fs.promises.mkdir(dirname(dest), { recursive: true })
        await fs.promises.copyFile(joinSegments(katexDist, file), dest)
        yield dest
      }
      const license = joinSegments(outputStaticPath, "katex", "LICENSE") as FilePath
      await fs.promises.copyFile(joinSegments(katexDist, "..", "LICENSE"), license)
      yield license
    }
  },
  async *partialEmit() {},
})
