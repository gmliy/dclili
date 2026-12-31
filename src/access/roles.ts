import crypto from 'node:crypto'
import type { Access, FieldAccess, PayloadRequest, Where } from 'payload'

type AuthUser = {
  id: number | string
  role?: 'admin' | 'vip' | 'member' | null
  vipExpiresAt?: string | null
  sessionVersion?: number | null
  bannedUntil?: string | null
  lockUntil?: string | null
  emailVerified?: boolean | null
}

export type VerifiedPayloadJwt = {
  id?: number | string
  email?: string
  collection?: string
  sid?: string
  sessionVersion?: number
  exp?: number
  iat?: number
}

let cachedDerivedSecret: { raw: string; derived: string } | null = null

function getDerivedPayloadSecret(): string {
  const raw = process.env.PAYLOAD_SECRET?.trim() || 'dclili-dev-secret-only-for-local-dev'
  if (cachedDerivedSecret && cachedDerivedSecret.raw === raw) {
    return cachedDerivedSecret.derived
  }
  const derived = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32)
  cachedDerivedSecret = { raw, derived }
  return derived
}

/**
 * 按与 Payload extractJWT 完全一致的优先级提取唯一 JWT 字符串：
 * 1. 仅接受精确大小写且单空格的 Authorization: JWT <token> 或 Bearer <token>；
 * 2. 否则解析 Cookie 头，按后出现的同名 payload-token 覆盖前者（与 Payload parseCookies Map 行为一致）。
 */
export function extractRawPayloadTokenFromHeaders(
  headers: { get?: (name: string) => string | null } | null | undefined,
): string | null {
  if (!headers?.get) return null

  const authHeader = headers.get('authorization')
  if (authHeader) {
    if (authHeader.startsWith('JWT ')) {
      const token = authHeader.slice(4).trim()
      if (token) return token
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim()
      if (token) return token
    }
  }

  const cookieHeader = headers.get('cookie')
  if (cookieHeader) {
    let lastToken: string | null = null
    for (const part of cookieHeader.split(';')) {
      const eqIdx = part.indexOf('=')
      if (eqIdx <= 0) continue
      const name = part.slice(0, eqIdx).trim()
      if (name === 'payload-token') {
        const rawVal = part.slice(eqIdx + 1).trim()
        if (rawVal) {
          try {
            lastToken = decodeURIComponent(rawVal)
          } catch {
            lastToken = rawVal
          }
        }
      }
    }
    if (lastToken) return lastToken
  }

  return null
}

/**
 * 使用与 Payload 一致的 HS256 派生密钥对 JWT 执行签名与过期校验，返回可信载荷。
 */
export function verifyPayloadJwtToken(token: string | null | undefined): VerifiedPayloadJwt | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string
    }
    if (header?.alg !== 'HS256') return null

    const expectedSig = crypto
      .createHmac('sha256', getDerivedPayloadSecret())
      .update(`${parts[0]}.${parts[1]}`)
      .digest()
    const actualSig = Buffer.from(parts[2], 'base64url')
    if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
      return null
    }

    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as VerifiedPayloadJwt
    if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export function verifyPayloadJwtFromHeaders(
  headers: { get?: (name: string) => string | null } | null | undefined,
): { present: boolean; payload: VerifiedPayloadJwt | null } {
  const token = extractRawPayloadTokenFromHeaders(headers)
  if (!token) return { present: false, payload: null }
  return { present: true, payload: verifyPayloadJwtToken(token) }
}

/**
 * 使用与 Payload 一致的 HS256 派生密钥签发会话 JWT（用于注册免验证分支直接签发登录态，避免重复 PBKDF2 校验）。
 */
export function signPayloadJwtToken(
  claims: Omit<VerifiedPayloadJwt, 'iat' | 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7,
): string {
  const nowSec = Math.floor(Date.now() / 1000)
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payloadB64 = Buffer.from(
    JSON.stringify({
      ...claims,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    }),
  ).toString('base64url')
  const sig = crypto
    .createHmac('sha256', getDerivedPayloadSecret())
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url')
  return `${headerB64}.${payloadB64}.${sig}`
}

/**
 * 从请求的 Authorization (JWT/Bearer) 或 Cookie (payload-token) 中验签并提取 JWT 会话版本号。
 */
export function extractJwtSessionVersionFromHeaders(
  headers: { get?: (name: string) => string | null } | null | undefined,
): number | null {
  const { present, payload } = verifyPayloadJwtFromHeaders(headers)
  if (!present || !payload) return null
  const ver = Number(payload.sessionVersion ?? 0)
  return Number.isFinite(ver) ? ver : 0
}

/**
 * 校验当前请求的 JWT 会话版本号是否与用户最新 sessionVersion 一致，
 * 确保修改或重置密码后，旧设备持有的 Cookie 或 Authorization JWT 在 /admin、/api/* 与 GraphQL 均立即失效。
 */
export const hasValidSessionVersion = (req: Pick<PayloadRequest, 'user' | 'headers'>): boolean => {
  const user = req.user as AuthUser | null | undefined
  if (!user) return false
  const dbSessionVersion = Number(user.sessionVersion ?? 0)
  if (!Number.isFinite(dbSessionVersion) || dbSessionVersion <= 0) return true
  const { present, payload } = verifyPayloadJwtFromHeaders(req.headers)
  // 若无外部令牌（如内部 Local API 调用），放行；若存在外部令牌则必须验签成功且版本号严格匹配
  if (!present) return true
  if (!payload) return false
  const tokenVersion = Number(payload.sessionVersion ?? 0)
  return Number.isFinite(tokenVersion) && tokenVersion === dbSessionVersion
}

export const getVerifiedReqUser = (
  req: Pick<PayloadRequest, 'user' | 'headers'>,
): AuthUser | null => {
  const user = req.user as AuthUser | null | undefined
  if (!user) return null
  if (user.bannedUntil) {
    const ms = Date.parse(user.bannedUntil)
    if (Number.isFinite(ms) && ms > Date.now()) return null
  }
  if (user.lockUntil) {
    const lockMs = Date.parse(user.lockUntil)
    if (Number.isFinite(lockMs) && lockMs > Date.now()) return null
  }
  if (!hasValidSessionVersion(req)) return null
  return user
}

export const isAdmin: Access = ({ req }) => {
  const user = getVerifiedReqUser(req)
  return user?.role === 'admin'
}

export const isAdminField: FieldAccess = ({ req }) => {
  const user = getVerifiedReqUser(req)
  return user?.role === 'admin'
}

export const isAdminOrSelf: Access = ({ req }) => {
  const user = getVerifiedReqUser(req)
  if (!user) return false
  if (user.role === 'admin') return true
  return {
    id: {
      equals: user.id,
    },
  }
}

/**
 * 判断用户是否拥有有效的 VIP 权限：
 * - admin 永久拥有权限
 * - vip 用户需未设置到期时间（视为永久）或 vipExpiresAt 晚于当前时间
 */
export const isVipOrAdminUser = (user: AuthUser | null | undefined): boolean => {
  if (!user) return false
  if (user.role === 'admin') return true
  if (user.role !== 'vip') return false
  if (!user.vipExpiresAt) return true
  const expiresTime = new Date(user.vipExpiresAt).getTime()
  if (Number.isNaN(expiresTime)) return false
  return expiresTime > Date.now()
}

/**
 * 字段级读取权限控制（用于视频流地址、VIP 文章正文、VIP 图集图片列表等），
 * 采用 fail-closed 策略：当 doc 或访问级别字段缺失时仅放行管理员/有效 VIP，
 * 防止通过 Payload REST ?select / ?where 或 GraphQL 绕过前台权限拦截。
 */
export const canReadProtectedField: FieldAccess = ({ req, doc }) => {
  const user = getVerifiedReqUser(req)
  if (isVipOrAdminUser(user)) return true

  const target = doc as { accessLevel?: string | null; isVip?: boolean | null } | null | undefined
  if (!target || (target.accessLevel == null && target.isVip == null)) {
    return false
  }
  const level = target.accessLevel || (target.isVip ? 'vip' : 'public')
  if (level === 'public') return true
  if (level === 'login') return Boolean(user)
  return false
}

export const publishedOrAdmin: Access = ({ req }) => {
  const user = getVerifiedReqUser(req)
  if (user?.role === 'admin') {
    return true
  }
  const where: Where = {
    and: [
      {
        status: {
          equals: 'published',
        },
      },
      {
        or: [
          { publishedAt: { exists: false } },
          { publishedAt: { less_than_equal: new Date().toISOString() } },
        ],
      },
    ],
  }
  return where
}
