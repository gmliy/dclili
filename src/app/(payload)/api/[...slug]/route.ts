import config from '@payload-config'
import '@payloadcms/next/css'
import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from '@payloadcms/next/routes'
import { NextResponse, type NextRequest } from 'next/server'

import { getVerifiedReqUser } from '@/access/roles'
import { getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute } from '@/lib/runtimeCache'

const restGet = REST_GET(config)
const restPost = REST_POST(config)
const restDelete = REST_DELETE(config)
const restPatch = REST_PATCH(config)
const restPut = REST_PUT(config)

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

type RouteContext = {
  params: Promise<{
    slug: string[]
  }>
}

function isLockedDocumentsPath(slug: string[]): boolean {
  return (slug[0] || '').toLowerCase() === 'payload-locked-documents'
}

async function requireVerifiedAdminForRest(req: NextRequest): Promise<NextResponse | null> {
  try {
    const payload = await getPayloadClient()
    const { user } = await payload.auth({ headers: req.headers })
    const verified = getVerifiedReqUser({ user: user as never, headers: req.headers })
    if (verified?.role === 'admin') {
      return null
    }
  } catch {
    // fall through to 403
  }
  return NextResponse.json(
    { error: '仅管理员可访问该接口' },
    { status: 403, headers: NO_STORE_HEADERS },
  )
}

async function resolveMediaAccessLevelByFilename(filename: string): Promise<string> {
  return getCachedOrCompute<string>(
    `media:meta:access:${filename}`,
    60_000,
    async () => {
      try {
        const payload = await getPayloadClient()
        const res = await payload.find({
          collection: 'media',
          where: {
            or: [
              { filename: { equals: filename } },
              { 'sizes.thumbnail.filename': { equals: filename } },
              { 'sizes.card.filename': { equals: filename } },
              { 'sizes.large.filename': { equals: filename } },
            ],
          },
          limit: 1,
          pagination: false,
          depth: 0,
          select: { accessLevel: true } as never,
          overrideAccess: true,
        })
        const doc = res.docs[0] as { accessLevel?: string | null } | undefined
        return doc?.accessLevel || 'public'
      } catch {
        return 'private'
      }
    },
    { staleWhileRevalidateMs: 120_000 },
  )
}

export const GET = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  if (isLockedDocumentsPath(slug)) {
    const denied = await requireVerifiedAdminForRest(req)
    if (denied) return denied
  }
  const response = await restGet(req, context)
  if (
    slug[0]?.toLowerCase() === 'media' &&
    slug[1]?.toLowerCase() === 'file' &&
    slug[2] &&
    (response.status === 200 || response.status === 206)
  ) {
    let decodedFilename = slug[2]
    try {
      decodedFilename = decodeURIComponent(slug[2])
    } catch {
      // keep raw
    }
    const accessLevel = await resolveMediaAccessLevelByFilename(decodedFilename)
    if (accessLevel === 'public') {
      const applyPublicCacheHeaders = (headers: Headers) => {
        headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800')
        const vary = headers.get('Vary')
        if (vary) {
          const filtered = vary
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && s.toLowerCase() !== 'cookie')
          if (filtered.length > 0) {
            headers.set('Vary', filtered.join(', '))
          } else {
            headers.delete('Vary')
          }
        }
      }
      try {
        // 优先直接修改原 Response 头，避免重新包装 ReadableStream 破坏流或编码头
        applyPublicCacheHeaders(response.headers)
        return response
      } catch {
        const nextHeaders = new Headers(response.headers)
        applyPublicCacheHeaders(nextHeaders)
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: nextHeaders,
        })
      }
    }
  }
  return response
}

export const POST = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  const routePath = slug.join('/').toLowerCase()

  if (isLockedDocumentsPath(slug)) {
    const denied = await requireVerifiedAdminForRest(req)
    if (denied) return denied
  }

  // 禁止直接调用 Payload 原生密码找回与重置接口，强制走带 Turnstile 与限流的 /site-api/auth/*
  if (routePath === 'users/forgot-password' || routePath === 'users/reset-password') {
    return NextResponse.json(
      { error: '请通过前台安全页面执行该操作' },
      { status: 403, headers: NO_STORE_HEADERS },
    )
  }

  // 守卫原生 refresh-token：校验封禁/锁定与已验签 sessionVersion，防止已吊销旧会话复活
  if (routePath === 'users/refresh-token') {
    const rate = checkRateLimit(req, 'payload:auth:refresh', {
      limit: 30,
      directLimit: 120,
      windowMs: 15 * 60 * 1000,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }
    try {
      const payload = await getPayloadClient()
      const { user } = await payload.auth({ headers: req.headers })
      const verified = getVerifiedReqUser({ user: user as never, headers: req.headers })
      if (!verified) {
        return NextResponse.json(
          { error: '会话已失效，请重新登录' },
          { status: 401, headers: NO_STORE_HEADERS },
        )
      }
    } catch {
      return NextResponse.json(
        { error: '会话校验失败，请重新登录' },
        { status: 401, headers: NO_STORE_HEADERS },
      )
    }
  }

  // 对 Payload 原生登录接口（供 /admin 后台使用）施加 IP 频率限制，防止暴力撞库
  if (routePath === 'users/login') {
    const rate = checkRateLimit(req, 'payload:admin:login', {
      limit: 10,
      directLimit: 60,
      windowMs: 15 * 60 * 1000,
    })
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds)
    }
  }

  return restPost(req, context)
}

export const DELETE = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  if (isLockedDocumentsPath(slug)) {
    const denied = await requireVerifiedAdminForRest(req)
    if (denied) return denied
  }
  return restDelete(req, context)
}

export const PATCH = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  if (isLockedDocumentsPath(slug)) {
    const denied = await requireVerifiedAdminForRest(req)
    if (denied) return denied
  }
  return restPatch(req, context)
}

export const PUT = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  if (isLockedDocumentsPath(slug)) {
    const denied = await requireVerifiedAdminForRest(req)
    if (denied) return denied
  }
  return restPut(req, context)
}

export const OPTIONS = REST_OPTIONS(config)
