import { createHash } from "node:crypto"
import { publication } from "../tools/web/publication.mjs"
import { deploymentTarget, previewTarget, productionTarget } from "../tools/web/targets.mjs"
import { renderAdminPage } from "../tools/web/admin-page.mjs"
import {
  CmsError,
  attachment,
  github,
  listNotes,
  maxInput,
  openNote,
  preview,
  publish,
  suggestNoteSlug,
} from "../tools/web/content.mjs"
import { changeDocument, changeStructure, getStructure } from "../tools/web/online-structure.mjs"
import { changeTemplate } from "../tools/web/online-templates.mjs"
import { createGitContentStore } from "../tools/web/git-content-store.mjs"
import { readRegistry } from "../tools/web/registry-state.mjs"
import { ContentValidationError } from "../tools/web/cms-error.mjs"
import { hiddenNoteRoutes } from "../tools/web/private-notes.mjs"
import { createPrivateGitStore } from "../tools/web/private-store.mjs"
import { privateDraftService } from "../tools/web/private-drafts.mjs"
import { privatePublication } from "../tools/web/private-publication.mjs"
import { privateWithdrawal, withdrawnRoutes } from "../tools/web/private-withdrawal.mjs"
import {
  authorizedSession,
  cookie,
  oauthCallback,
  oauthCookie,
  oauthStart,
  OAuthError,
  privateOAuthCookie,
  privateSessionCookie,
  readConfig,
  readPrivateConfig,
  revoke,
  sessionCookie,
  verifyWriter,
} from "../tools/web/auth.mjs"

function respond(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(data))
}

function redirect(res, location, cookies) {
  res.writeHead(303, { Location: location, ...(cookies ? { "Set-Cookie": cookies } : {}) })
  res.end()
}

async function json(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new CmsError(415, "JSON 요청만 사용할 수 있습니다.")
  }
  if (Number(req.headers["content-length"]) > maxInput)
    throw new CmsError(413, "요청 용량을 초과했습니다.")
  let value = req.body
  if (value === undefined) {
    const chunks = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (bytes > maxInput) throw new CmsError(413, "요청 용량을 초과했습니다.")
      chunks.push(chunk)
    }
    value = Buffer.concat(chunks).toString("utf8")
  }
  if (Buffer.isBuffer(value)) value = value.toString("utf8")
  try {
    if (typeof value === "string") value = JSON.parse(value)
    if (!value || Array.isArray(value) || typeof value !== "object")
      throw new Error("Expected object")
  } catch {
    throw new CmsError(400, "요청 내용을 읽을 수 없습니다.")
  }
  if (Buffer.byteLength(JSON.stringify(value)) > maxInput)
    throw new CmsError(413, "요청 용량을 초과했습니다.")
  return value
}

export function createAdmin({ env = process.env, request = fetch, now = Date.now } = {}) {
  const target =
    deploymentTarget(env) ?? (env.VERCEL_ENV === "production" ? productionTarget : previewTarget)
  return async function admin(req, res) {
    const config = readConfig(env, req.headers.host)
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Robots-Tag", "noindex, nofollow")
    const url = new URL(req.url, config?.origin ?? "https://preview.invalid")
    const action = url.searchParams.get("action")
    const callback =
      req.method === "GET" &&
      !action &&
      (url.searchParams.has("code") || url.searchParams.has("error"))
    if (req.method === "GET" && !callback && !action) {
      res.setHeader("X-Frame-Options", "DENY")
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      )
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      res.end(renderAdminPage({ production: target.mode === "production" }))
      return
    }
    try {
      if (config && req.headers.host !== new URL(config.origin).host) {
        return respond(res, 403, { error: "설정된 관리자 주소에서 접속하세요." })
      }
      if (req.method === "POST" && config && req.headers.origin !== config.origin) {
        return respond(res, 403, { error: "요청 출처를 확인할 수 없습니다." })
      }
      const session = config ? authorizedSession(req, config, now()) : null
      if (req.method === "GET" && action === "session") {
        return respond(res, 200, {
          enabled: Boolean(config),
          authorized: Boolean(session),
          login: session?.login,
          ...(target.mode === "production" && { mode: target.mode }),
        })
      }
      if (!config)
        return respond(res, 503, { error: "온라인 관리자 인증 설정을 기다리고 있습니다." })
      if (req.method === "GET" && action === "login") {
        const flow = oauthStart(config, now())
        return redirect(res, flow.redirect, flow.cookie)
      }
      if (callback) {
        const login = await oauthCallback(req, url, config, now(), request)
        return redirect(res, "/api/admin", [
          cookie(oauthCookie, "", 0),
          cookie(privateOAuthCookie, "", 0),
          cookie(privateSessionCookie, "", 0),
          login,
        ])
      }
      if (req.method === "POST" && action === "logout") {
        const privateConfig = readPrivateConfig(env, req, now())
        const privateSession = privateConfig && authorizedSession(req, privateConfig, now())
        if (privateSession) await revoke(privateSession, privateConfig, request)
        await revoke(session, config, request)
        res.setHeader("Set-Cookie", [
          cookie(sessionCookie, "", 0),
          cookie(oauthCookie, "", 0),
          cookie(privateSessionCookie, "", 0),
          cookie(privateOAuthCookie, "", 0),
        ])
        return respond(res, 200, { authorized: false })
      }
      if (!session) return respond(res, 401, { error: "GitHub 관리자 로그인이 필요합니다." })
      if (action?.startsWith("private-")) {
        // Legacy public-repository draft writes are deliberately disabled.
        if (target.mode !== "production")
          throw new CmsError(403, "운영 관리자에서 비공개 저장소를 사용하세요.")
        if (action === "private-unpublish")
          throw new CmsError(409, "공개 취소 기능의 새 저장소 연동을 준비하고 있습니다.")
        const privateConfig = readPrivateConfig(env, req, now())
        if (!privateConfig) throw new CmsError(503, "비공개 저장소 인증 설정을 확인하세요.")
        const privateSession = authorizedSession(req, privateConfig, now())
        if (!privateSession) throw new CmsError(403, "비공개 저장소에 별도로 로그인하세요.")
        const privateApi = github(privateSession.token, request)
        await verifyWriter(privateApi, privateSession, privateConfig)
        const store = await createPrivateGitStore(privateApi, env, privateSession.id)
        const drafts = privateDraftService(store)
        if (
          req.method === "POST" &&
          ["private-prepare-withdrawal", "private-withdraw"].includes(action)
        ) {
          const input = await json(req)
          const publicApi = github(session.token, request)
          await verifyWriter(publicApi, session, config)
          const binding = createHash("sha256")
            .update(JSON.stringify([privateConfig.parentBinding, privateSession.token]))
            .digest("hex")
          const conversion = privateWithdrawal({
            publicApi,
            privateStore: store,
            drafts,
            key: privateConfig.key,
            actor: privateSession.id,
            binding,
            now,
          })
          const selection = { path: input.path, revision: input.revision }
          const result =
            action === "private-prepare-withdrawal"
              ? await conversion.prepare(selection)
              : await conversion.withdraw({
                  ...selection,
                  approval: input.approval,
                  confirmWithdrawal: input.confirmWithdrawal,
                })
          return respond(res, 200, result)
        }
        if (
          req.method === "POST" &&
          ["private-prepare-publication", "private-publish"].includes(action)
        ) {
          const input = await json(req)
          const publicApi = github(session.token, request)
          await verifyWriter(publicApi, session, config)
          const binding = createHash("sha256")
            .update(JSON.stringify([privateConfig.parentBinding, privateSession.token]))
            .digest("hex")
          const conversion = privatePublication({
            drafts,
            publicApi,
            key: privateConfig.key,
            actor: privateSession.id,
            binding,
            now,
          })
          const selection = {
            privateId: input.privateId,
            privateRevision: input.privateRevision,
          }
          const result =
            action === "private-prepare-publication"
              ? await conversion.prepare(selection)
              : await conversion.publish({
                  ...selection,
                  approval: input.approval,
                  confirmPublic: input.confirmPublic,
                })
          return respond(res, 200, result)
        }
        if (req.method === "GET" && action === "private-list")
          return respond(res, 200, await drafts.list())
        if (req.method === "GET" && action === "private-note")
          return respond(res, 200, await drafts.open(url.searchParams.get("id")))
        if (req.method === "POST" && ["private-save", "private-delete"].includes(action)) {
          const input = await json(req)
          const result =
            action === "private-save" ? await drafts.save(input, now()) : await drafts.remove(input)
          return respond(res, 200, result)
        }
        return respond(res, 404, { error: "비공개 기능을 찾을 수 없습니다." })
      }
      const api = github(session.token, request)
      if (req.method === "GET" && action === "registry")
        return respond(res, 200, await getStructure(api, target))
      if (req.method === "GET" && action === "notes")
        return respond(res, 200, await listNotes(api, url.searchParams.get("q") ?? "", target))
      if (req.method === "GET" && action === "note")
        return respond(res, 200, await openNote(api, url.searchParams.get("path"), target))
      if (req.method === "GET" && action === "slug") {
        return respond(
          res,
          200,
          await suggestNoteSlug(api, Object.fromEntries(url.searchParams), target),
        )
      }
      if (req.method === "GET" && action === "status") {
        const input = Object.fromEntries(url.searchParams)
        return respond(
          res,
          200,
          await publication(
            api,
            input,
            target.mode === "preview" ? { ...target, blogOrigin: config.origin } : target,
            request,
            async (path) => {
              if (target.mode === "production" && input.intent === "withdraw")
                return withdrawnRoutes(api, input)
              if (target.mode === "production" && input.intent === "unpublish")
                return hiddenNoteRoutes(api, path, input.revision)
              return (await openNote(api, path, target)).route
            },
          ),
        )
      }
      if (req.method === "POST" && ["attach", "preview"].includes(action)) {
        const input = await json(req)
        const { registry } = await readRegistry(createGitContentStore(api, target))
        return respond(
          res,
          200,
          action === "attach"
            ? attachment(input, registry)
            : await preview(input, target, registry),
        )
      }
      if (req.method === "POST" && ["registry", "move", "delete"].includes(action)) {
        const input = await json(req)
        await verifyWriter(api, session, config)
        const result =
          action === "registry"
            ? await changeStructure(api, input, target)
            : await changeDocument(api, input, target, action)
        return respond(res, 200, result)
      }
      if (req.method === "POST" && action === "template") {
        const input = await json(req)
        await verifyWriter(api, session, config)
        return respond(res, 200, await changeTemplate(api, input, target))
      }
      if (req.method === "POST" && action === "publish") {
        const input = await json(req)
        await verifyWriter(api, session, config)
        return respond(res, 200, await publish(api, input, now(), target))
      }
      return respond(res, 404, { error: "관리자 기능을 찾을 수 없습니다." })
    } catch (error) {
      if (callback) {
        const reason = error instanceof OAuthError ? error.reason : "auth"
        return redirect(res, "/api/admin?login_error=" + reason, cookie(oauthCookie, "", 0))
      }
      let status = error instanceof CmsError ? error.status : 500
      if (status === 401 && action?.startsWith("private-")) {
        res.setHeader("Set-Cookie", cookie(privateSessionCookie, "", 0))
        status = 403
      } else if (status === 401) {
        res.setHeader("Set-Cookie", [
          cookie(sessionCookie, "", 0),
          cookie(privateSessionCookie, "", 0),
          cookie(privateOAuthCookie, "", 0),
        ])
      }
      return respond(res, status, {
        ...(error instanceof ContentValidationError && {
          kind: "contentValidation",
          ...(error.issue && { issue: error.issue }),
        }),
        error:
          error instanceof CmsError
            ? error.message
            : "요청을 완료하지 못했습니다. 잠시 후 다시 시도하세요.",
      })
    }
  }
}

export default createAdmin()
