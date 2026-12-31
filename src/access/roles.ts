import type { Access, FieldAccess, PayloadRequest, Where } from 'payload'

type AuthUser = {
  id: number | string
  role?: 'admin' | 'vip' | 'member' | null
  vipExpiresAt?: string | null
  sessionVersion?: number | null
  bannedUntil?: string | null
}

function decodeJwtSessionVersion(token: string | null | undefined): number | null {
  if (!token) return null
  const parts = token.trim().split('.')
  if (parts.length !== 3) return null
  try {
    const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      sessionVersion?: unknown
    }
    const ver = Number(decoded.sessionVersion ?? 0)
    return Number.isFinite(ver) ? ver : 0
  } catch {
    return null
  }
}

/**
 * 从请求的 Authorization (JWT/Bearer) 或 Cookie (payload-token) 中提取 JWT 会话版本号。
 */
export function extractJwtSessionVersionFromHeaders(
  headers: { get?: (name: string) => string | null } | null | undefined,
): number | null {
  if (!headers?.get) return null

  const authHeader = headers.get('authorization')?.trim()
  if (authHeader) {
    const authMatch = authHeader.match(/^(?:JWT|Bearer)\s+([^\s]+)$/i)
    if (authMatch?.[1]) {
      const fromAuth = decodeJwtSessionVersion(authMatch[1])
      if (fromAuth !== null) return fromAuth
    }
  }

  const cookieHeader = headers.get('cookie')
  if (cookieHeader) {
    const cookieMatch = cookieHeader.match(/(?:^|;\s*)payload-token=([^;]+)/)
    if (cookieMatch?.[1]) {
      return decodeJwtSessionVersion(cookieMatch[1])
    }
  }

  return null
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
  const tokenVersion = extractJwtSessionVersionFromHeaders(req.headers)
  // 若无外部令牌（如内部 Local API 调用），放行；否则必须严格匹配
  if (tokenVersion === null) return true
  return tokenVersion === dbSessionVersion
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
 * 防止通过 Payload REST API (/api/*) 或 GraphQL 绕过前台权限拦截。
 */
export const canReadProtectedField: FieldAccess = ({ req, doc }) => {
  const target = doc as { accessLevel?: string | null; isVip?: boolean | null } | null | undefined
  const level = target?.accessLevel || (target?.isVip ? 'vip' : 'public')
  if (level === 'public') return true
  const user = getVerifiedReqUser(req)
  if (level === 'login') return Boolean(user)
  return isVipOrAdminUser(user)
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
