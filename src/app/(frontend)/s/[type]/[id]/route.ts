import { NextResponse } from 'next/server'

import { getPayloadClient, getServerUrl, isDocScheduledForFuture } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute } from '@/lib/runtimeCache'

export const dynamic = 'force-dynamic'

const TYPE_MAP = {
  v: { collection: 'videos', prefix: '/videos' },
  g: { collection: 'galleries', prefix: '/galleries' },
  a: { collection: 'articles', prefix: '/articles' },
  c: { collection: 'series', prefix: '/series' },
} as const

type ShortType = keyof typeof TYPE_MAP

const ALLOWED_ATTRIBUTION_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'ref',
] as const

function buildRedirectDestination(baseUrl: string, pathname: string, requestUrl: string): string {
  const dest = new URL(pathname, baseUrl)
  try {
    const incoming = new URL(requestUrl)
    for (const key of ALLOWED_ATTRIBUTION_PARAMS) {
      const value = incoming.searchParams.get(key)?.trim()
      if (value && value.length <= 120) {
        dest.searchParams.set(key, value)
      }
    }
  } catch {
    // 忽略无法解析的查询参数
  }
  return dest.toString()
}

export async function GET(
  request: Request,
  context: { params: Promise<{ type: string; id: string }> },
) {
  const rate = checkRateLimit(request, 'shortlink:get', {
    limit: 120,
    directLimit: 360,
    windowMs: 60 * 1000,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  const noIndexErrorHeaders = {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  }

  const { type, id: rawId } = await context.params
  const numId = Number.parseInt(rawId, 10)
  if (!Number.isInteger(numId) || numId <= 0 || String(numId) !== rawId) {
    return NextResponse.json({ error: '无效的短链编号' }, { status: 404, headers: noIndexErrorHeaders })
  }

  const baseUrl = getServerUrl()

  // 兼容创作者短链 /s/r/[id] -> /r/[id]
  if (type === 'r') {
    try {
      const exists = await getCachedOrCompute<boolean>(
        `content:shortlink:r:${numId}`,
        120_000,
        async () => {
          const payload = await getPayloadClient()
          try {
            const user = await payload.findByID({
              collection: 'users',
              id: numId,
              depth: 0,
              select: {},
              overrideAccess: true,
            })
            return Boolean(user)
          } catch {
            return false
          }
        },
        { staleWhileRevalidateMs: 300_000 },
      )
      if (!exists) {
        return NextResponse.json({ error: '创作者不存在' }, { status: 404, headers: noIndexErrorHeaders })
      }
      const destination = buildRedirectDestination(baseUrl, `/r/${numId}`, request.url)
      return NextResponse.redirect(destination, {
        status: 302,
        headers: {
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
          'X-Robots-Tag': 'noindex, follow',
        },
      })
    } catch (err) {
      console.error('[shortlink creator] lookup failed:', err)
      return NextResponse.json(
        { error: '短链解析失败，请稍后重试' },
        { status: 500, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } },
      )
    }
  }

  if (!(type in TYPE_MAP)) {
    return NextResponse.json({ error: '无效的短链类型' }, { status: 404, headers: noIndexErrorHeaders })
  }

  const target = TYPE_MAP[type as ShortType]
  try {
    const slug = await getCachedOrCompute<string | null>(
      `content:shortlink:${type}:${numId}`,
      120_000,
      async () => {
        const payload = await getPayloadClient()
        const selectFields =
          target.collection === 'series'
            ? ({ slug: true, status: true } as never)
            : ({ slug: true, status: true, publishedAt: true } as never)
        let doc: { slug?: string; status?: string; publishedAt?: string | null } | null = null
        try {
          doc = (await payload.findByID({
            collection: target.collection,
            id: numId,
            depth: 0,
            select: selectFields,
            overrideAccess: true,
          })) as { slug?: string; status?: string; publishedAt?: string | null } | null
        } catch {
          return null
        }

        if (!doc || !doc.slug || doc.status !== 'published' || isDocScheduledForFuture(doc)) {
          return null
        }
        return doc.slug
      },
      { staleWhileRevalidateMs: 300_000 },
    )

    if (!slug) {
      return NextResponse.json(
        { error: '内容不存在或尚未发布' },
        { status: 404, headers: noIndexErrorHeaders },
      )
    }

    const destination = buildRedirectDestination(
      baseUrl,
      `${target.prefix}/${encodeURIComponent(slug)}`,
      request.url,
    )
    return NextResponse.redirect(destination, {
      status: 302,
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
        'X-Robots-Tag': 'noindex, follow',
      },
    })
  } catch (err) {
    console.error('[shortlink content] lookup failed:', err)
    return NextResponse.json(
      { error: '短链解析失败，请稍后重试' },
      { status: 500, headers: noIndexErrorHeaders },
    )
  }
}
