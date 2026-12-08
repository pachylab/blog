import {
  authorizedSession,
  cookie,
  oauthCallback,
  OAuthError,
  oauthStart,
  privateOAuthCookie,
  privateSessionCookie,
  readConfig,
  readPrivateConfig,
  revoke,
} from "../tools/web/auth.mjs"
import { github } from "../tools/web/content.mjs"
import { verifyWriter } from "../tools/web/auth.mjs"

function respond(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(data))
}

function redirect(res, location, cookies) {
  res.writeHead(303, { Location: location, "Set-Cookie": cookies })
  res.end()
}

export function createPrivateAuth({ env = process.env, request = fetch, now = Date.now } = {}) {
  return async function privateAuth(req, res) {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("X-Robots-Tag", "noindex, nofollow")
    const time = now()
    const publicConfig = readConfig(env, req.headers.host)
    if (
      !publicConfig ||
      publicConfig.target.mode !== "production" ||
      publicConfig.origin !== publicConfig.target.adminOrigin ||
      req.headers.host !== new URL(publicConfig.origin).host
    )
      return respond(res, 403, { error: "공개 관리자 인증 설정 또는 접속 주소를 확인하세요." })
    if (!authorizedSession(req, publicConfig, time))
      return respond(res, 401, { error: "공개 관리자 로그인이 만료되었습니다." })

    const url = new URL(req.url, publicConfig.origin)
    const action = url.searchParams.get("action")
    if (env.PACHYLAB_PRIVATE_AUTH_ENABLED !== "true") {
      if (req.method === "GET" && action === "session")
        return respond(res, 200, { enabled: false, authorized: false })
      return respond(res, 403, {
        error: "비공개 저장소 기능이 운영 환경에서 비활성화되어 있습니다.",
      })
    }
    const config = readPrivateConfig(env, req, time)
    if (!config)
      return respond(res, 503, { error: "비공개 GitHub App과 저장소 환경변수 설정을 확인하세요." })

    const callback =
      req.method === "GET" &&
      !action &&
      (url.searchParams.has("code") || url.searchParams.has("error"))
    if (req.method === "POST" && req.headers.origin !== config.origin)
      return respond(res, 403, { error: "요청 출처를 확인하세요." })

    const session = authorizedSession(req, config, time)
    try {
      if (req.method === "GET" && action === "session") {
        if (session) await verifyWriter(github(session.token, request), session, config)
        return respond(res, 200, { enabled: true, authorized: Boolean(session) })
      }
      if (req.method === "GET" && action === "login") {
        const flow = oauthStart(config, time)
        return redirect(res, flow.redirect, [cookie(privateSessionCookie, "", 0), flow.cookie])
      }
      if (callback) {
        const login = await oauthCallback(req, url, config, time, request)
        return redirect(res, "/api/admin", [cookie(privateOAuthCookie, "", 0), login])
      }
      if (req.method === "POST" && action === "logout") {
        await revoke(session, config, request)
        res.setHeader("Set-Cookie", [
          cookie(privateSessionCookie, "", 0),
          cookie(privateOAuthCookie, "", 0),
        ])
        return respond(res, 200, { authorized: false })
      }
      return respond(res, 404, { error: "인증 기능을 찾을 수 없습니다." })
    } catch (error) {
      if (callback) {
        const reason = error instanceof OAuthError ? error.reason : "auth"
        return redirect(res, "/api/admin?private_login_error=" + reason, [
          cookie(privateOAuthCookie, "", 0),
          cookie(privateSessionCookie, "", 0),
        ])
      }
      res.setHeader("Set-Cookie", cookie(privateSessionCookie, "", 0))
      return respond(res, 403, { error: "비공개 저장소 인증을 다시 확인하세요." })
    }
  }
}

export default createPrivateAuth()
