import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { hasActiveGalleryImportJobs } from '@/lib/galleryImportQueue'
import { withLock } from '@/lib/lock'

import { extractLexicalMediaIds, extractMediaId } from '@/lib/mediaAccess'
import { getCurrentUser, getMediaUrl, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Media, SiteSetting } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

// 15 分钟新建保护窗口：避免误删正在投稿或后台图集导入中的刚上传图片
const ORPHAN_GRACE_MS = 15 * 60 * 1000

async function fetchAllCollectionDocs<T>(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  collection: 'media' | 'videos' | 'galleries' | 'articles' | 'series' | 'categories' | 'users',
  select?: Record<string, boolean>,
): Promise<{ docs: T[]; truncated: boolean }> {
  const docs: T[] = []
  let page = 1
  const pageSize = 200
  const maxPages = 500
  let truncated = false
  while (page <= maxPages) {
    const res = await payload.find({
      collection,
      limit: pageSize,
      page,
      depth: 0,
      overrideAccess: true,
      ...(select ? { select: select as never } : {}),
    })
    docs.push(...(res.docs as T[]))
    if (!res.hasNextPage) break
    if (page === maxPages) {
      truncated = true
      break
    }
    page += 1
  }
  return { docs, truncated }
}

function collectDynamicMediaFieldNames(fields: unknown): string[] {
  if (!Array.isArray(fields)) return []
  const names: string[] = []
  for (const field of fields) {
    if (!field || typeof field !== 'object') continue
    const f = field as { name?: unknown; type?: unknown; relationTo?: unknown; fields?: unknown }
    if (
      typeof f.name === 'string' &&
      (f.type === 'upload' || f.type === 'relationship') &&
      (f.relationTo === 'media' || (Array.isArray(f.relationTo) && f.relationTo.includes('media')))
    ) {
      names.push(f.name)
    }
    if (Array.isArray(f.fields)) {
      names.push(...collectDynamicMediaFieldNames(f.fields))
    }
  }
  return names
}

async function collectReferencedMediaIds(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
): Promise<{ used: Set<number>; truncated: boolean }> {
  const used = new Set<number>()

  const categoryMediaFields = collectDynamicMediaFieldNames(
    payload.collections?.categories?.config?.fields,
  )
  const categorySelect =
    categoryMediaFields.length > 0
      ? Object.fromEntries(categoryMediaFields.map((name) => [name, true]))
      : undefined

  const [videosRes, galleriesRes, articlesRes, seriesRes, categoriesRes, usersRes, siteSettings] =
    await Promise.all([
      fetchAllCollectionDocs<{ coverImage?: unknown }>(payload, 'videos', { coverImage: true }),
      fetchAllCollectionDocs<{
        coverImage?: unknown
        images?: Array<{ image?: unknown }> | null
      }>(payload, 'galleries', { coverImage: true, images: true }),
      fetchAllCollectionDocs<{ coverImage?: unknown; content?: unknown }>(payload, 'articles', {
        coverImage: true,
        content: true,
      }),
      fetchAllCollectionDocs<{ coverImage?: unknown }>(payload, 'series', { coverImage: true }),
      categorySelect
        ? fetchAllCollectionDocs<Record<string, unknown>>(payload, 'categories', categorySelect)
        : Promise.resolve({ docs: [] as Record<string, unknown>[], truncated: false }),
      fetchAllCollectionDocs<{ avatar?: unknown }>(payload, 'users', { avatar: true }),
      payload.findGlobal({
        slug: 'site-settings',
        depth: 0,
        overrideAccess: true,
      }) as Promise<SiteSetting | null>,
    ])

  const truncated =
    videosRes.truncated ||
    galleriesRes.truncated ||
    articlesRes.truncated ||
    seriesRes.truncated ||
    categoriesRes.truncated ||
    usersRes.truncated

  for (const v of videosRes.docs) {
    const id = extractMediaId(v.coverImage)
    if (id) used.add(id)
  }

  for (const g of galleriesRes.docs) {
    const coverId = extractMediaId(g.coverImage)
    if (coverId) used.add(coverId)
    if (Array.isArray(g.images)) {
      for (const item of g.images) {
        const mid = extractMediaId(item?.image)
        if (mid) used.add(mid)
      }
    }
  }

  for (const a of articlesRes.docs) {
    const coverId = extractMediaId(a.coverImage)
    if (coverId) used.add(coverId)
    for (const mid of extractLexicalMediaIds(a.content)) {
      used.add(mid)
    }
  }

  for (const s of seriesRes.docs) {
    const coverId = extractMediaId(s.coverImage)
    if (coverId) used.add(coverId)
  }

  for (const c of categoriesRes.docs) {
    for (const fieldName of categoryMediaFields) {
      const val = c[fieldName]
      if (Array.isArray(val)) {
        for (const item of val) {
          const cid = extractMediaId(item)
          if (cid) used.add(cid)
        }
      } else {
        const cid = extractMediaId(val)
        if (cid) used.add(cid)
      }
    }
  }

  for (const u of usersRes.docs) {
    const avatarId = extractMediaId(u.avatar)
    if (avatarId) used.add(avatarId)
  }

  if (siteSettings) {
    const seoDefaultId = extractMediaId(siteSettings.seoDefaultImage)
    if (seoDefaultId) used.add(seoDefaultId)
    if (Array.isArray(siteSettings.heroBanners)) {
      for (const banner of siteSettings.heroBanners) {
        const bid = extractMediaId(banner?.image)
        if (bid) used.add(bid)
      }
    }
  }

  return { used, truncated }
}

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行扫描' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:orphan-media-scan', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const payload = await getPayloadClient()
    const [mediaRes, refRes] = await Promise.all([
      fetchAllCollectionDocs<Media>(payload, 'media', {
        filename: true,
        alt: true,
        filesize: true,
        accessLevel: true,
        prefix: true,
        url: true,
        sizes: true,
        createdAt: true,
      }),
      collectReferencedMediaIds(payload),
    ])

    const allMedia = mediaRes.docs
    const nowMs = Date.now()
    const unreferenced = refRes.truncated ? [] : allMedia.filter((m) => !refRes.used.has(m.id))
    let skippedRecentCount = 0
    const orphans = unreferenced
      .filter((m) => {
        const createdMs = m.createdAt ? new Date(m.createdAt).getTime() : 0
        if (Number.isFinite(createdMs) && createdMs > 0 && nowMs - createdMs < ORPHAN_GRACE_MS) {
          skippedRecentCount += 1
          return false
        }
        return true
      })
      .map((m) => ({
        id: m.id,
        filename: m.filename || `media-${m.id}`,
        alt: m.alt || '',
        filesize: Number(m.filesize ?? 0),
        accessLevel: m.accessLevel || 'public',
        url: getMediaUrl(m, 'thumbnail') || m.url || null,
        createdAt: m.createdAt,
      }))

    const totalBytes = orphans.reduce((sum, item) => sum + item.filesize, 0)

    return NextResponse.json({
      ok: true,
      totalMedia: allMedia.length,
      orphanCount: orphans.length,
      skippedRecentCount,
      hasActiveImportJobs: hasActiveGalleryImportJobs(),
      totalBytes,
      truncated: refRes.truncated || mediaRes.truncated,
      items: orphans.slice(0, 200),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[admin/orphan-media GET] error:', err)
    return NextResponse.json({ error: '扫描孤儿媒体失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return forbiddenOriginResponse()
  }

  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可执行清理' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:orphan-media-delete', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as { ids?: number[] }
    const rawIds = Array.isArray(body.ids) ? body.ids : []
    const candidateIds = Array.from(
      new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)),
    ).slice(0, 100)

    if (candidateIds.length === 0) {
      return NextResponse.json({ error: '请先选择要清理的媒体文件' }, { status: 400 })
    }

    return await withLock('admin:orphan-media:delete', async () => {
    if (hasActiveGalleryImportJobs()) {
      return NextResponse.json(
        { error: '当前有图集后台导入任务正在执行，请待导入完成后再清理孤儿媒体，避免误删' },
        { status: 409 },
      )
    }
    const payload = await getPayloadClient()
    // 删除前二次核验引用关系，防止误删刚刚被新内容引用的图片
    const { used: usedIds, truncated } = await collectReferencedMediaIds(payload)
    if (truncated) {
      return NextResponse.json(
        { error: '内容数量超过安全扫描上限，为防止误删已暂停自动清理' },
        { status: 409 },
      )
    }
    const unreferencedIds = candidateIds.filter((id) => !usedIds.has(id))
    const cutoffIso = new Date(Date.now() - ORPHAN_GRACE_MS).toISOString()
    const eligibleRes =
      unreferencedIds.length > 0
        ? await payload.find({
            collection: 'media',
            where: {
              and: [
                { id: { in: unreferencedIds } },
                { createdAt: { less_than_equal: cutoffIso } },
              ],
            },
            limit: unreferencedIds.length,
            pagination: false,
            depth: 0,
            select: {},
            overrideAccess: true,
          })
        : { docs: [] }
    const safeIds = eligibleRes.docs.map((doc) => Number(doc.id)).filter((id) => Number.isInteger(id) && id > 0)

    let deletedCount = 0
    for (const id of safeIds) {
      try {
        await payload.delete({
          collection: 'media',
          id,
          overrideAccess: true,
        })
        deletedCount += 1
      } catch {
        // 单个删除失败继续清理其余项
      }
    }

    if (deletedCount > 0) {
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'orphan_media_delete',
        targetType: 'media',
        targetCount: deletedCount,
        summary: `清理 ${deletedCount} 个未引用孤儿媒体文件`,
      })
    }

    return NextResponse.json({
      ok: true,
      deletedCount,
      skippedReferenced: candidateIds.length - safeIds.length,
    })
    })
  } catch (err) {
    console.error('[admin/orphan-media DELETE] error:', err)
    return NextResponse.json({ error: '清理孤儿媒体失败' }, { status: 500 })
  }
}
