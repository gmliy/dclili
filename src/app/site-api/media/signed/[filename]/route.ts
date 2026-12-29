import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient, getServerUrl, hasVipAccess } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import {
  createPresignedS3GetUrl,
  getSignedUrlTtlSeconds,
  isS3SignedUrlEnabled,
} from '@/lib/s3Presign'
import type { Media } from '@/payload-types'

export const dynamic = 'force-dynamic'

const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
}

type CachedMediaMeta = {
  id: number
  accessLevel: 'public' | 'login' | 'vip' | 'private'
  prefix: string
}

function isSafeMediaFilename(name: string): boolean {
  if (!name || name.length > 260) return false
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes('\0')) {
    return false
  }
  return !/[\r\n\t]/.test(name)
}

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename: rawFilename } = await context.params
  let filename: string
  try {
    filename = decodeURIComponent(rawFilename || '').trim()
  } catch {
    return NextResponse.json({ error: '无效的文件名' }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS })
  }

  if (!isSafeMediaFilename(filename)) {
    return NextResponse.json({ error: '无效的文件名' }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'media:signed', {
    limit: 180,
    directLimit: 600,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  // 若未启用 S3 预签名模式，平滑回退到 Payload 鉴权文件接口
  if (!isS3SignedUrlEnabled()) {
    return NextResponse.redirect(
      new URL(`/api/media/file/${encodeURIComponent(filename)}`, getServerUrl()),
      {
        status: 302,
        headers: {
          'Cache-Control': 'private, no-store',
          Vary: 'Cookie',
        },
      },
    )
  }

  let user: Awaited<ReturnType<typeof getCurrentUser>>
  let mediaMeta: CachedMediaMeta | null
  try {
    ;[user, mediaMeta] = await Promise.all([
      getCurrentUser(),
      getCachedOrCompute<CachedMediaMeta | null>(
        `media:meta:${filename}`,
        60_000,
        async () => {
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
            select: { accessLevel: true, prefix: true } as never,
            overrideAccess: true,
          })
          const doc = res.docs[0] as (Media & { prefix?: string | null }) | undefined
          if (!doc) return null
          const rawLevel = doc.accessLevel
          const accessLevel: CachedMediaMeta['accessLevel'] =
            rawLevel === 'private' || rawLevel === 'vip' || rawLevel === 'login' ? rawLevel : 'public'
          const rawPrefix = typeof doc.prefix === 'string' ? doc.prefix.trim() : ''
          const prefix = rawPrefix ? `${rawPrefix.replace(/^\/+|\/+$/g, '')}/` : ''
          return {
            id: doc.id,
            accessLevel,
            prefix,
          }
        },
        { staleWhileRevalidateMs: 120_000 },
      ),
    ])
  } catch (err) {
    console.error('[media/signed] lookup failed:', err)
    return NextResponse.json(
      { error: '媒体信息读取失败，请稍后重试' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    )
  }

  if (!mediaMeta) {
    return NextResponse.json(
      { error: '媒体文件不存在' },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    )
  }

  // 严格按文件访问等级鉴权
  if (mediaMeta.accessLevel === 'private') {
    if (user?.role !== 'admin') {
      return NextResponse.json(
        { error: '无权访问私有媒体文件' },
        { status: user ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS },
      )
    }
  } else if (mediaMeta.accessLevel === 'vip') {
    if (!hasVipAccess(user)) {
      return NextResponse.json(
        { error: '该媒体为 VIP 专属内容' },
        { status: user ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS },
      )
    }
  } else if (mediaMeta.accessLevel === 'login') {
    if (!user) {
      return NextResponse.json(
        { error: '请先登录后查看该媒体' },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
      )
    }
  }

  const ttlSeconds = getSignedUrlTtlSeconds()
  const signedUrl = createPresignedS3GetUrl(`${mediaMeta.prefix}${filename}`, ttlSeconds)
  if (!signedUrl) {
    return NextResponse.json(
      { error: '签名存储配置不可用' },
      { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
    )
  }

  return NextResponse.redirect(signedUrl, {
    status: 302,
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
