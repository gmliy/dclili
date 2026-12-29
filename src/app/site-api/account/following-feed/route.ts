import { NextResponse } from 'next/server'

import { getCurrentUser, getPayloadClient, getPublishedWhere } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { Follow } from '@/payload-types'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json(
      { ok: true, latestPublishedAt: null, followingCount: 0 },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  const rate = checkRateLimit(request, 'account:following-feed', {
    limit: 60,
    windowMs: 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const data = await getCachedOrCompute(
      `following:ping:${user.id}`,
      60_000,
      async () => {
        const payload = await getPayloadClient()
        const followsRes = await payload.find({
          collection: 'follows',
          where: { follower: { equals: user.id } },
          limit: 100,
          pagination: false,
          depth: 0,
          select: { following: true } as never,
          overrideAccess: true,
        })
        const authorIds = (followsRes.docs as Follow[])
          .map((f) => (typeof f.following === 'object' && f.following ? f.following.id : Number(f.following)))
          .filter((id) => Number.isInteger(id) && id > 0)

        if (authorIds.length === 0) {
          return { latestPublishedAt: null, followingCount: 0 }
        }

        const publishedWhere = getPublishedWhere()
        const authorWhere = { and: [publishedWhere, { author: { in: authorIds } }] }
        const [vRes, gRes, aRes] = await Promise.all([
          payload.find({
            collection: 'videos',
            where: authorWhere as never,
            sort: '-publishedAt',
            limit: 1,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'galleries',
            where: authorWhere as never,
            sort: '-publishedAt',
            limit: 1,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'articles',
            where: authorWhere as never,
            sort: '-publishedAt',
            limit: 1,
            pagination: false,
            depth: 0,
            select: { publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
        ])

        const timestamps = [vRes.docs[0], gRes.docs[0], aRes.docs[0]]
          .map((d) => {
            const doc = d as { publishedAt?: string | null; createdAt?: string } | undefined
            return doc?.publishedAt || doc?.createdAt || null
          })
          .filter((t): t is string => Boolean(t))
          .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())

        return {
          latestPublishedAt: timestamps[0] || null,
          followingCount: authorIds.length,
        }
      },
      { staleWhileRevalidateMs: 60_000 },
    )

    return NextResponse.json(
      { ok: true, ...data },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[account/following-feed] error:', err)
    return NextResponse.json(
      { ok: true, latestPublishedAt: null, followingCount: 0 },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  }
}
