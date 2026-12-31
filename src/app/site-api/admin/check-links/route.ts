import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import {
  forbiddenOriginResponse,
  isBlockedPrivateHostAsync,
  isSameOriginRequest,
} from '@/lib/security'
import type { Video } from '@/payload-types'

type LinkCheckTarget = {
  videoId: number
  title: string
  slug: string
  sourceLabel: string
  url: string
}

type BrokenLinkItem = LinkCheckTarget & {
  status: number | null
  error: string
  latencyMs: number
  adminUrl: string
}


const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

async function safeFetchWithRedirects(
  initialUrl: string,
  init: Omit<RequestInit, 'redirect'>,
  maxRedirects = 5,
): Promise<{ res?: Response; blockedError?: string }> {
  let currentUrl = initialUrl
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (await isBlockedPrivateHostAsync(currentUrl)) {
      return { blockedError: '非法或内网地址已拦截' }
    }
    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
    })
    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location')
      if (!location) {
        return { res }
      }
      await res.body?.cancel().catch(() => {})
      if (hop === maxRedirects) {
        return { blockedError: '重定向次数过多' }
      }
      try {
        currentUrl = new URL(location, currentUrl).toString()
      } catch {
        return { blockedError: '无效的重定向目标地址' }
      }
      continue
    }
    return { res }
  }
  return { blockedError: '重定向次数过多' }
}

async function probeVideoUrl(url: string): Promise<{ ok: boolean; status: number | null; error: string }> {
  if (await isBlockedPrivateHostAsync(url)) {
    return { ok: false, status: null, error: '非法或内网地址已拦截' }
  }

  try {
    const headAttempt = await safeFetchWithRedirects(url, { method: 'HEAD' })
    if (headAttempt.blockedError || !headAttempt.res) {
      return { ok: false, status: null, error: headAttempt.blockedError || '请求被拦截' }
    }
    const headRes = headAttempt.res
    await headRes.body?.cancel().catch(() => {})
    if (headRes.ok) {
      return { ok: true, status: headRes.status, error: '' }
    }
    // 部分 CDN/对象存储不支持 HEAD，降级用 Range GET 探测前 1KB
    if (headRes.status === 405 || headRes.status === 403 || headRes.status === 400) {
      const getAttempt = await safeFetchWithRedirects(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
      })
      if (getAttempt.blockedError || !getAttempt.res) {
        return { ok: false, status: null, error: getAttempt.blockedError || '请求被拦截' }
      }
      const getRes = getAttempt.res
      await getRes.body?.cancel().catch(() => {})
      if (getRes.ok || getRes.status === 206) {
        return { ok: true, status: getRes.status, error: '' }
      }
      return { ok: false, status: getRes.status, error: `HTTP ${getRes.status}` }
    }
    return { ok: false, status: headRes.status, error: `HTTP ${headRes.status}` }
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return { ok: false, status: null, error: isTimeout ? '连接超时' : '连接失败或目标不可达' }
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行死链巡检' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:check-links', {
    limit: 10,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as { page?: number }
    const page = Math.max(1, Number.parseInt(String(body.page ?? 1), 10) || 1)
    const pageSize = 40

    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'videos',
      where: { status: { equals: 'published' } },
      sort: '-publishedAt',
      page,
      limit: pageSize,
      depth: 0,
      select: {
        title: true,
        slug: true,
        videoUrl: true,
        sources: true,
      } as never,
      overrideAccess: true,
    })

    const targets: LinkCheckTarget[] = []
    for (const v of res.docs as Video[]) {
      if (v.videoUrl) {
        targets.push({
          videoId: v.id,
          title: v.title,
          slug: v.slug,
          sourceLabel: '主线路',
          url: v.videoUrl,
        })
      }
      if (Array.isArray(v.sources)) {
        for (const s of v.sources) {
          if (s?.url) {
            targets.push({
              videoId: v.id,
              title: v.title,
              slug: v.slug,
              sourceLabel: s.label || '备用线路',
              url: s.url,
            })
          }
        }
      }
    }

    const broken: BrokenLinkItem[] = []
    const concurrency = 8

    for (let i = 0; i < targets.length; i += concurrency) {
      const slice = targets.slice(i, i + concurrency)
      const results = await Promise.all(
        slice.map(async (item) => {
          const startedAt = Date.now()
          const check = await probeVideoUrl(item.url)
          return { item, check, latencyMs: Date.now() - startedAt }
        }),
      )
      for (const { item, check, latencyMs } of results) {
        if (!check.ok) {
          broken.push({
            ...item,
            status: check.status,
            error: check.error,
            latencyMs,
            adminUrl: `/admin/collections/videos/${item.videoId}`,
          })
        }
      }
    }

    return NextResponse.json({
      ok: true,
      page,
      checkedVideos: res.docs.length,
      checkedLinks: targets.length,
      healthyLinks: Math.max(0, targets.length - broken.length),
      hasNextPage: res.hasNextPage,
      totalVideos: res.totalDocs,
      broken,
    })
  } catch (err) {
    console.error('[admin/check-links] error:', err)
    return NextResponse.json({ error: '视频死链巡检失败' }, { status: 500 })
  }
}
