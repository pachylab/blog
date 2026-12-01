import { createServer } from "node:http"
import { access } from "node:fs/promises"
import serve from "serve-handler"

const port = Number(process.env.PACHYLAB_PREVIEW_PORT ?? 4174)
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("미리보기 포트를 확인하세요.")
await access("public/blog/build-version.json")
createServer((req, res) =>
  serve(req, res, {
    public: "public",
    cleanUrls: true,
    directoryListing: false,
  }),
).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port + "/blog/"))
