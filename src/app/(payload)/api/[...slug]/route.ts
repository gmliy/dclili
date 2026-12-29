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

import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'

const restPost = REST_POST(config)

type RouteContext = {
  params: Promise<{
    slug: string[]
  }>
}

export const GET = REST_GET(config)

export const POST = async (req: NextRequest, context: RouteContext) => {
  const { slug = [] } = await context.params
  const routePath = slug.join('/').toLowerCase()

  // 禁止直接调用 Payload 原生密码找回与重置接口，强制走带 Turnstile 与限流的 /site-api/auth/*
  if (routePath === 'users/forgot-password' || routePath === 'users/reset-password') {
    return NextResponse.json(
      { error: '请通过前台安全页面执行该操作' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    )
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

export const DELETE = REST_DELETE(config)
export const PATCH = REST_PATCH(config)
export const PUT = REST_PUT(config)
export const OPTIONS = REST_OPTIONS(config)
