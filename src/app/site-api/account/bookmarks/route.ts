import { NextResponse } from 'next/server'

import { withLock } from '@/lib/lock'
import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Bookmark } from '@/payload-types'

const DEFAULT_FOLDER = '默认收藏'

function normalizeFolderName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 32)
  return cleaned || DEFAULT_FOLDER
}

/**
 * 移动单条收藏至指定收藏夹，或批量重命名用户的某个收藏夹
 */
export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }

  const rate = checkRateLimit(request, 'account:bookmark-folder', {
    limit: 60,
    windowMs: 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }

    const body = rawBody as {
      bookmarkId?: number
      folder?: string
      renameFrom?: string
      renameTo?: string
    }

    const payload = await getPayloadClient()

    // 批量重命名收藏夹
    if (typeof body.renameFrom === 'string' && body.renameFrom.trim()) {
      const fromName = normalizeFolderName(body.renameFrom)
      const toName = normalizeFolderName(body.renameTo)
      if (fromName === toName) {
        return NextResponse.json({ ok: true, folder: toName, updated: 0 })
      }

      const updated = await withLock(`bookmarks:u:${user.id}`, async () => {
        const res = await payload.update({
          collection: 'bookmarks',
          where: {
            and: [
              { user: { equals: user.id } },
              fromName === DEFAULT_FOLDER
                ? {
                    or: [
                      { folder: { equals: DEFAULT_FOLDER } },
                      { folder: { exists: false } },
                    ],
                  }
                : { folder: { equals: fromName } },
            ],
          },
          data: { folder: toName },
          overrideAccess: true,
        })
        return Array.isArray(res.docs) ? res.docs.length : 0
      })

      return NextResponse.json({ ok: true, folder: toName, updated })
    }

    // 移动单条收藏至指定分组
    const bookmarkId = Number(body.bookmarkId)
    if (!Number.isInteger(bookmarkId) || bookmarkId <= 0) {
      return NextResponse.json({ error: '无效的收藏记录 ID' }, { status: 400 })
    }

    const existing = (await payload
      .findByID({
        collection: 'bookmarks',
        id: bookmarkId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as Bookmark | null

    const ownerId =
      existing && typeof existing.user === 'object' ? existing.user?.id : existing?.user
    if (!existing || ownerId !== user.id) {
      return NextResponse.json({ error: '收藏记录不存在或无权操作' }, { status: 404 })
    }

    const folder = normalizeFolderName(body.folder)
    await payload.update({
      collection: 'bookmarks',
      id: existing.id,
      data: { folder },
      overrideAccess: true,
    })

    return NextResponse.json({ ok: true, bookmarkId: existing.id, folder })
  } catch (err) {
    console.error('[account/bookmarks] PATCH error:', err)
    return NextResponse.json({ error: '更新收藏夹失败，请稍后重试' }, { status: 500 })
  }
}
