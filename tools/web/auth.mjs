import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"
import { CmsError, github } from "./content.mjs"
import { deploymentTarget, repository, repositoryId } from "./targets.mjs"
import { privateRepository } from "./private-store.mjs"

const loginEndpoint = "https://github.com/login/oauth/"
export const sessionCookie = "__Host-pachylab_session"
export const oauthCookie = "__Host-pachylab_oauth"
export const privateSessionCookie = "__Host-pachylab_private_session"
export const privateOAuthCookie = "__Host-pachylab_private_oauth"
const sessionSeconds = 3600
const authorizationSeconds = 600
const exchangeReasons = new Map([
  ["incorrect_client_credentials", "credentials"],
  ["redirect_uri_mismatch", "callback"],
  ["bad_verification_code", "code"],
  ["invalid_grant", "code"],
  ["unverified_user_email", "email"],
  ["invalid_client", "credentials"],
  ["invalid_code_verifier", "code"],
  ["repository_not_found", "repository"],
  ["app_not_installed", "installation"],
  ["installation_missing_access", "installation"],
])

export class OAuthError extends CmsError {
  constructor(status, message, reason) {
    super(status, message)
    this.reason = reason
  }
}

export function readConfig(env, host) {
  const clientId = env.PACHYLAB_GITHUB_APP_CLIENT_ID?.trim()
  const clientSecret = env.PACHYLAB_GITHUB_APP_CLIENT_SECRET?.trim()
  const secret = env.PACHYLAB_CMS_SESSION_KEY
  const target = deploymentTarget(env)
  if (!target || !clientId || !clientSecret || !secret) return null
  const allowed = [
    target.adminOrigin,
    ...(target.legacyAdminOrigin ? [target.legacyAdminOrigin] : []),
  ]
  if (env.VERCEL_ENV && env.PACHYLAB_WEB_ORIGIN && !allowed.includes(env.PACHYLAB_WEB_ORIGIN))
    return null
  const text = env.VERCEL_ENV
    ? (allowed.find((origin) => new URL(origin).host === host) ?? target.adminOrigin)
    : (env.PACHYLAB_WEB_ORIGIN ?? target.adminOrigin)
  try {
    const url = new URL(text)
    const key = Buffer.from(secret, "base64url")
    const adminIds = (env.PACHYLAB_ADMIN_IDS ?? "262262308").split(",").map((id) => id.trim())
    if (
      url.protocol !== "https:" ||
      url.origin !== text ||
      key.length !== 32 ||
      key.toString("base64url") !== secret ||
      !adminIds.every((id) => /^[1-9][0-9]*$/.test(id))
    )
      return null
    return { clientId, clientSecret, key, origin: text, target, adminIds: new Set(adminIds) }
  } catch {
    return null
  }
}

export function cookie(name, value, age) {
  return name + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + age
}

function tokenFrom(req, name) {
  const prefix = name + "="
  return (req.headers.cookie ?? "")
    .split(/;\s*/)
    .find((entry) => entry.startsWith(prefix))
    ?.slice(prefix.length)
}

// Derived only from the verified public session on the canonical production host.
export function readPrivateConfig(env, req, now) {
  if (env.PACHYLAB_PRIVATE_AUTH_ENABLED !== "true") return null
  const publicConfig = readConfig(env, req.headers.host)
  if (
    !publicConfig ||
    publicConfig.target.mode !== "production" ||
    publicConfig.origin !== publicConfig.target.adminOrigin ||
    req.headers.host !== new URL(publicConfig.origin).host
  )
    return null

  const parent = authorizedSession(req, publicConfig, now)
  if (!parent || !Number.isSafeInteger(parent.id) || parent.id <= 0) return null
  const clientId = env.PACHYLAB_PRIVATE_APP_CLIENT_ID?.trim()
  const clientSecret = env.PACHYLAB_PRIVATE_APP_CLIENT_SECRET?.trim()
  const secret = env.PACHYLAB_PRIVATE_SESSION_KEY
  if (
    !clientId ||
    !clientSecret ||
    clientId === publicConfig.clientId ||
    clientSecret === publicConfig.clientSecret ||
    typeof secret !== "string"
  )
    return null

  try {
    const key = Buffer.from(secret, "base64url")
    if (key.length !== 32 || key.toString("base64url") !== secret || key.equals(publicConfig.key))
      return null
    return {
      ...publicConfig,
      clientId,
      clientSecret,
      key,
      privateTarget: privateRepository(env),
      adminIds: new Set([String(parent.id)]),
      parentUntil: parent.until,
      parentBinding: createHash("sha256").update(tokenFrom(req, sessionCookie)).digest("hex"),
    }
  } catch {
    return null
  }
}

function binding(config, name) {
  const identity = [name, config.target.mode, config.origin, config.clientId]
  if (config.privateTarget) identity.push(config.privateTarget.id, config.parentBinding)
  return Buffer.from(JSON.stringify(identity))
}

function seal(config, name, data) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", config.key, nonce)
  cipher.setAAD(binding(config, name))
  const bytes = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), bytes]).toString("base64url")
}

function unseal(req, config, name, now) {
  const value = tokenFrom(req, name)
  if (!value || value.length > 3800) return null
  try {
    const bytes = Buffer.from(value, "base64url")
    const decipher = createDecipheriv("aes-256-gcm", config.key, bytes.subarray(0, 12))
    decipher.setAAD(binding(config, name))
    decipher.setAuthTag(bytes.subarray(12, 28))
    const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]))
    return data && Number.isFinite(data.until) && data.until > now ? data : null
  } catch {
    return null
  }
}

function equals(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function callbackUrl(config) {
  return config.origin + (config.privateTarget ? "/api/private-auth" : "/api/admin")
}

export function oauthStart(config, now) {
  const state = randomBytes(24).toString("base64url")
  const verifier = randomBytes(32).toString("base64url")
  const name = config.privateTarget ? privateOAuthCookie : oauthCookie
  const value = seal(config, name, {
    state,
    verifier,
    until: now + authorizationSeconds * 1000,
  })
  const query = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: callbackUrl(config),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  })
  return {
    redirect: loginEndpoint + "authorize?" + query,
    cookie: cookie(name, value, authorizationSeconds),
  }
}

async function assertRepositoryAccess(api, config) {
  if (config.privateTarget) return assertPrivateRepositoryAccess(api, config.privateTarget)
  const target = config.target
  const repo = await api("/repositories/" + repositoryId)
  if (repo.id !== repositoryId || repo.full_name !== repository || !repo.permissions?.push) {
    throw new OAuthError(403, "관리자에게 이 저장소의 편집 권한이 필요합니다.", "repository")
  }
  const { installations } = await api("/user/installations?per_page=100")
  const own = installations?.find(
    (installation) =>
      installation.account?.id === repo.owner.id &&
      installation.repository_selection === "selected" &&
      installation.permissions?.contents === "write" &&
      installation.permissions?.actions === "read" &&
      (target.mode !== "production" || installation.permissions?.pull_requests === "write"),
  )
  if (!own) {
    throw new OAuthError(403, "이 저장소로 제한된 GitHub App 설치를 확인하세요.", "installation")
  }
  const scoped = await api("/user/installations/" + Number(own.id) + "/repositories?per_page=2")
  if (
    scoped.total_count !== 1 ||
    !scoped.repositories?.some((entry) => entry.id === repositoryId)
  ) {
    throw new OAuthError(
      403,
      "GitHub App에 pachylab/blog 저장소 하나를 선택하세요.",
      "installation",
    )
  }
}

// Private OAuth is a separate App, scoped to one private repository. The
// public App's existing scope and cookie binding remain unchanged.
async function assertPrivateRepositoryAccess(api, target) {
  const repo = await api("/repositories/" + target.id)
  if (
    repo?.id !== target.id ||
    repo.full_name !== target.name ||
    repo.private !== true ||
    repo.visibility !== "private" ||
    repo.default_branch !== target.branch ||
    repo.archived !== false ||
    repo.permissions?.pull !== true ||
    repo.permissions?.push !== true
  ) {
    throw new OAuthError(403, "비공개 저장소의 접근권한을 확인하세요.", "repository")
  }
  const { installations } = await api("/user/installations?per_page=100")
  const own = installations?.find(
    (installation) =>
      Number.isSafeInteger(installation.id) &&
      installation.id > 0 &&
      Number.isSafeInteger(repo.owner?.id) &&
      installation.account?.id === repo.owner.id &&
      installation.repository_selection === "selected" &&
      installation.permissions?.contents === "write" &&
      installation.permissions?.metadata === "read" &&
      Object.entries(installation.permissions).every(
        ([key, value]) =>
          (key === "contents" && value === "write") ||
          (key === "metadata" && value === "read"),
      ),
  )
  if (!own) {
    throw new OAuthError(403, "비공개 GitHub App의 설치 범위를 확인하세요.", "installation")
  }
  const scoped = await api("/user/installations/" + own.id + "/repositories?per_page=2")
  if (
    scoped.total_count !== 1 ||
    scoped.repositories?.length !== 1 ||
    scoped.repositories[0].id !== target.id
  ) {
    throw new OAuthError(403, "비공개 저장소만 GitHub App에 연결하세요.", "installation")
  }
}

// The token endpoint can return extension error codes. Retain short protocol
// identifiers for diagnosis, never provider prose or any value from the request.
function providerIdentifier(value, fields) {
  if (
    typeof value !== "string" ||
    value.length > 64 ||
    !/^(?:[a-z]{2,20}_){1,6}[a-z]{2,20}$/.test(value) ||
    /^(?:gh[a-z]|github_pat|vcp|vct|vca)_/.test(value) ||
    [...fields.values()].some((input) => input.includes(value) || value.includes(input))
  )
    return null
  return value
}

function exchangeFailure(reason, status, provider, requestId, topics) {
  const http = Number.isInteger(status) ? "HTTP " + status : "no HTTP response"
  const context = [
    provider && "provider=" + provider,
    /^[0-9A-F]{1,16}(?::[0-9A-F]{1,16}){2,6}$/i.test(requestId ?? "") && "request=" + requestId,
    topics?.length && "topics=" + topics.join(","),
  ]
    .filter(Boolean)
    .join(" ")
  console.warn(
    "GitHub OAuth exchange failed (" + reason + ", " + http + ")." + (context ? " " + context : ""),
  )
  return new OAuthError(401, "GitHub 인증 코드 교환에 실패했습니다.", reason)
}

async function exchangeCode(fields, request) {
  let response
  let result
  try {
    response = await request(loginEndpoint + "access_token", {
      method: "POST",
      body: fields,
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    })
    result = await response.json()
  } catch {
    throw exchangeFailure("upstream", response?.status)
  }
  if (
    response.status === 429 ||
    response.status >= 500 ||
    !result ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    throw exchangeFailure("upstream", response.status)
  }
  if (!response.ok || Object.hasOwn(result, "error")) {
    const provider = providerIdentifier(result.error, fields)
    const reason = exchangeReasons.get(result.error) ?? "exchange"
    const description =
      typeof result.error_description === "string" ? result.error_description.toLowerCase() : ""
    const topics =
      reason === "exchange"
        ? [
            "repository",
            "installation",
            "permission",
            "organization",
            "saml",
            "approval",
            "suspended",
            "verifier",
            "pkce",
            "rate limit",
            "private",
            "disabled",
          ].filter((word) => description.includes(word))
        : []
    throw exchangeFailure(
      reason,
      response.status,
      provider,
      response.headers.get("x-github-request-id"),
      topics,
    )
  }
  if (typeof result.access_token !== "string" || !result.access_token) {
    throw exchangeFailure("upstream", response.status)
  }
  return result
}

export async function oauthCallback(req, url, config, now, request) {
  const name = config.privateTarget ? privateOAuthCookie : oauthCookie
  const prior = unseal(req, config, name, now)
  const code = url.searchParams.get("code")
  if (!prior || !equals(prior.state, url.searchParams.get("state"))) {
    throw new OAuthError(403, "GitHub 로그인 요청을 다시 시작하세요.", "restart")
  }
  const providerError = url.searchParams.get("error")
  if (providerError === "access_denied") {
    throw new OAuthError(403, "GitHub 로그인이 취소되었습니다.", "cancelled")
  }
  if (providerError !== null || !code) {
    throw new OAuthError(401, "GitHub 인증을 완료할 수 없습니다.", "auth")
  }
  const fields = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    code_verifier: prior.verifier,
    redirect_uri: callbackUrl(config),
    repository_id: String(config.privateTarget?.id ?? repositoryId),
  })
  const result = await exchangeCode(fields, request)
  if (
    !/^ghu_[a-zA-Z0-9_]+$/.test(result.access_token ?? "") ||
    !Number.isInteger(result.expires_in) ||
    result.expires_in <= 0 ||
    result.scope
  ) {
    throw new OAuthError(401, "만료되는 GitHub App 사용자 토큰이 필요합니다.", "token")
  }
  const api = github(result.access_token, request)
  const user = await api("/user")
  if (!config.adminIds.has(String(user.id)))
    throw new OAuthError(403, "허용된 GitHub 관리자만 로그인할 수 있습니다.", "account")
  await assertRepositoryAccess(api, config)
  const parentAge = config.privateTarget
    ? Math.floor((config.parentUntil - now) / 1000)
    : Infinity
  const age = Math.min(sessionSeconds, result.expires_in, parentAge)
  if (age <= 0) throw new OAuthError(403, "관리자 세션을 다시 확인하세요.", "restart")
  const sessionName = config.privateTarget ? privateSessionCookie : sessionCookie
  const value = seal(config, sessionName, {
    id: user.id,
    login: String(user.login).slice(0, 80),
    token: result.access_token,
    until: now + age * 1000,
  })
  return cookie(sessionName, value, age)
}

export function authorizedSession(req, config, now) {
  const name = config.privateTarget ? privateSessionCookie : sessionCookie
  const session = unseal(req, config, name, now)
  if (!session || !config.adminIds.has(String(session.id))) return null
  if (config.privateTarget && !(session.until <= config.parentUntil)) return null
  return session
}

export async function verifyWriter(api, session, config) {
  const user = await api("/user")
  if (user.id !== session.id) throw new CmsError(403, "관리자 계정을 다시 확인하세요.")
  await assertRepositoryAccess(api, config)
}

export async function revoke(session, config, request) {
  if (!session) return
  try {
    await request(
      "https://api.github.com/applications/" + encodeURIComponent(config.clientId) + "/token",
      {
        method: "DELETE",
        headers: {
          Authorization:
            "Basic " + Buffer.from(config.clientId + ":" + config.clientSecret).toString("base64"),
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ access_token: session.token }),
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      },
    )
  } catch {
    // Local logout still clears the session cookie when GitHub is unavailable.
  }
}
