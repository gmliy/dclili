import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'
import { invalidateSeriesCache } from '@/lib/runtimeCache'

import { getCachedTags, getCurrentUser, getPayloadClient, resolveAccessLevel, resolveMediaUrl } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { AccessLevel, TargetCollection } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

const VALID_COLLECTIONS: TargetCollection[] = ['videos', 'galleries', 'articles']
const VALID_ACCESS_LEVELS: AccessLevel[] = ['public', 'login', 'vip']

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可访问批量管理' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:bulk-content:get', {
    limit: 90,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const url = new URL(request.url)
    const rawCol = url.searchParams.get('collection') || 'videos'
    const collection: TargetCollection = VALID_COLLECTIONS.includes(rawCol as TargetCollection)
      ? (rawCol as TargetCollection)
      : 'videos'
    const status = url.searchParams.get('status') || 'all'
    const accessLevel = url.searchParams.get('accessLevel') || 'all'
    const sortParam = url.searchParams.get('sort') || 'created'
    const sortField =
      sortParam === 'views' ? '-viewCount' : sortParam === 'published' ? '-publishedAt' : '-createdAt'
    const categoryId = Number(url.searchParams.get('categoryId') || 0)
    const tagId = Number(url.searchParams.get('tagId') || 0)
    const q = (url.searchParams.get('q') || '').trim().slice(0, 60)
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1)
    const nowIso = new Date().toISOString()

    const conditions: Record<string, unknown>[] = []
    if (status === 'published') {
      conditions.push({ status: { equals: 'published' } })
      conditions.push({
        or: [{ publishedAt: { exists: false } }, { publishedAt: { less_than_equal: nowIso } }],
      })
    } else if (status === 'scheduled') {
      conditions.push({ status: { equals: 'published' } })
      conditions.push({ publishedAt: { greater_than: nowIso } })
    } else if (status === 'draft') {
      conditions.push({ status: { equals: 'draft' } })
    }
    if (accessLevel === 'vip') {
      conditions.push({
        or: [
          { accessLevel: { equals: 'vip' } },
          {
            and: [
              { accessLevel: { exists: false } },
              { isVip: { equals: true } },
            ],
          },
        ],
      })
    } else if (accessLevel === 'login') {
      conditions.push({ accessLevel: { equals: 'login' } })
    } else if (accessLevel === 'public') {
      conditions.push({
        or: [
          { accessLevel: { equals: 'public' } },
          {
            and: [
              { accessLevel: { exists: false } },
              {
                or: [
                  { isVip: { equals: false } },
                  { isVip: { exists: false } },
                ],
              },
            ],
          },
        ],
      })
    }
    if (Number.isInteger(categoryId) && categoryId > 0) {
      conditions.push({ categories: { in: [categoryId] } })
    }
    if (Number.isInteger(tagId) && tagId > 0) {
      conditions.push({ tags: { in: [tagId] } })
    }
    if (q) {
      conditions.push({ title: { contains: q } })
    }

    const [payload, cachedTags] = await Promise.all([getPayloadClient(), getCachedTags()])

    const [res, seriesRes] = await Promise.all([
      payload.find({
        collection,
        where: (conditions.length > 0 ? { and: conditions } : {}) as never,
        sort: sortField,
        page,
        limit: 25,
        depth: 1,
        select: {
          title: true,
          slug: true,
          ...(collection === 'galleries' || collection === 'videos' ? { modelName: true } : {}),
          status: true,
          accessLevel: true,
          isVip: true,
          isPinned: true,
          coverImage: true,
          categories: true,
          tags: true,
          publishedAt: true,
          createdAt: true,
          viewCount: true,
        } as never,
        overrideAccess: true,
      }),
      payload
        .find({
          collection: 'series',
          sort: '-updatedAt',
          limit: 100,
          pagination: false,
          depth: 0,
          select: { title: true } as never,
          overrideAccess: true,
        })
        .catch(() => ({ docs: [] as Array<{ id: number; title: string }> })),
    ])

    const items = await Promise.all(
      (res.docs as Array<Record<string, unknown>>).map(async (doc) => {
        const cats = Array.isArray(doc.categories)
          ? (doc.categories as Array<{ id?: number; name?: string } | number>)
              .map((c) => (typeof c === 'object' && c?.name ? c.name : ''))
              .filter(Boolean)
          : []
        const tags = Array.isArray(doc.tags)
          ? (doc.tags as Array<{ id?: number; name?: string } | number>)
              .map((t) => (typeof t === 'object' && t?.name ? t.name : ''))
              .filter(Boolean)
          : []
        const publishedAt = (doc.publishedAt as string | null) || null
        const isScheduled =
          doc.status === 'published' &&
          Boolean(publishedAt) &&
          Number.isFinite(Date.parse(publishedAt!)) &&
          Date.parse(publishedAt!) > Date.now()
        const coverUrl = await resolveMediaUrl(doc.coverImage as never, 'thumbnail').catch(() => null)
        return {
          id: Number(doc.id),
          title: String(doc.title || ''),
          slug: String(doc.slug || ''),
          modelName: typeof doc.modelName === 'string' ? doc.modelName.trim() : '',
          status: doc.status === 'published' ? 'published' : 'draft',
          isScheduled,
          isPinned: doc.isPinned === true,
          coverUrl,
          accessLevel: resolveAccessLevel(doc as { accessLevel?: AccessLevel | null; isVip?: boolean | null }),
          categories: cats,
          tags,
          viewCount: Number(doc.viewCount || 0),
          publishedAt: (doc.publishedAt as string | null) || null,
          createdAt: String(doc.createdAt || ''),
          adminUrl: `/admin/collections/${collection}/${doc.id}`,
        }
      }),
    )

    return NextResponse.json(
      {
        ok: true,
        collection,
        page: res.page ?? page,
        totalPages: res.totalPages ?? 1,
        totalDocs: res.totalDocs ?? items.length,
        items,
        tags: cachedTags.map((t) => ({ id: t.id, name: t.name })),
        seriesList: (seriesRes.docs as Array<{ id: number; title?: string }>).map((s) => ({
          id: Number(s.id),
          title: String(s.title || `专题 #${s.id}`),
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[admin/bulk-content] GET error:', err)
    return NextResponse.json({ error: '获取内容列表失败' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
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
    return NextResponse.json({ error: '仅管理员可执行批量内容操作' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:bulk-content', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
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
      collection?: TargetCollection
      ids?: number[]
      action?:
        | 'publish'
        | 'draft'
        | 'setAccessLevel'
        | 'setCategory'
        | 'addTag'
        | 'removeTag'
        | 'pin'
        | 'unpin'
        | 'delete'
        | 'addToSeries'
        | 'setModelName'
      accessLevel?: AccessLevel
      categoryId?: number
      tagId?: number
      seriesId?: number
      modelName?: string
    }

    const collection = body.collection
    if (!collection || !VALID_COLLECTIONS.includes(collection)) {
      return NextResponse.json({ error: '无效的内容类型' }, { status: 400 })
    }

    const ids = Array.from(
      new Set(
        (Array.isArray(body.ids) ? body.ids : [])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ).slice(0, 50)

    if (ids.length === 0) {
      return NextResponse.json({ error: '请先勾选至少一条内容' }, { status: 400 })
    }

    const payload = await getPayloadClient()
    let updated = 0

    if (body.action === 'publish' || body.action === 'draft') {
      const targetStatus = body.action === 'publish' ? 'published' : 'draft'
      const nowMs = Date.now()
      const nowIso = new Date(nowMs).toISOString()
      const existingPublishedAt = new Map<number, string | null>()
      if (targetStatus === 'published') {
        const existingRes = await payload.find({
          collection,
          where: { id: { in: ids } },
          limit: ids.length,
          pagination: false,
          depth: 0,
          select: { publishedAt: true } as never,
          overrideAccess: true,
        })
        for (const doc of existingRes.docs as Array<{ id: number; publishedAt?: string | null }>) {
          existingPublishedAt.set(Number(doc.id), doc.publishedAt ?? null)
        }
      }
      for (const id of ids) {
        const rawPublishedAt = existingPublishedAt.get(id)
        const parsedMs = rawPublishedAt ? new Date(rawPublishedAt).getTime() : Number.NaN
        const hasPastPublishedAt = Number.isFinite(parsedMs) && parsedMs <= nowMs
        await payload
          .update({
            collection,
            id,
            data:
              targetStatus === 'published'
                ? hasPastPublishedAt
                  ? { status: 'published' }
                  : { status: 'published', publishedAt: nowIso }
                : { status: 'draft' },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量${targetStatus === 'published' ? '发布' : '下架为草稿'} ${updated} 条内容`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已批量${targetStatus === 'published' ? '发布' : '下架为草稿'} ${updated} 条内容`,
      })
    }

    if (body.action === 'setAccessLevel') {
      if (!body.accessLevel || !VALID_ACCESS_LEVELS.includes(body.accessLevel)) {
        return NextResponse.json({ error: '无效的访问权限等级' }, { status: 400 })
      }
      for (const id of ids) {
        await payload
          .update({
            collection,
            id,
            data: {
              accessLevel: body.accessLevel,
              isVip: body.accessLevel === 'vip',
            },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量将 ${updated} 条内容的访问权限改为 ${body.accessLevel.toUpperCase()}`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已将 ${updated} 条内容的访问权限更新为 ${body.accessLevel.toUpperCase()}`,
      })
    }

    if (body.action === 'setCategory') {
      const categoryId = Number(body.categoryId)
      if (!Number.isInteger(categoryId) || categoryId <= 0) {
        return NextResponse.json({ error: '请选择有效分类' }, { status: 400 })
      }
      const catDoc = await payload
        .findByID({ collection: 'categories', id: categoryId, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (!catDoc) {
        return NextResponse.json({ error: '所选分类不存在' }, { status: 404 })
      }
      for (const id of ids) {
        await payload
          .update({
            collection,
            id,
            data: { categories: [categoryId] },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量将 ${updated} 条内容归入分类「${(catDoc as { name?: string }).name || categoryId}」`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已将 ${updated} 条内容归入所选分类`,
      })
    }

    if (body.action === 'addTag') {
      const tagId = Number(body.tagId)
      if (!Number.isInteger(tagId) || tagId <= 0) {
        return NextResponse.json({ error: '请选择有效标签' }, { status: 400 })
      }
      const tagDoc = await payload
        .findByID({ collection: 'tags', id: tagId, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (!tagDoc) {
        return NextResponse.json({ error: '所选标签不存在' }, { status: 404 })
      }
      for (const id of ids) {
        const current = (await payload
          .findByID({
            collection,
            id,
            depth: 0,
            select: { tags: true } as never,
            overrideAccess: true,
          })
          .catch(() => null)) as { tags?: Array<number | { id: number }> | null } | null
        if (!current) continue
        const existingTagIds = Array.isArray(current.tags)
          ? current.tags
              .map((t) => (typeof t === 'object' ? Number(t?.id) : Number(t)))
              .filter((n) => Number.isInteger(n) && n > 0)
          : []
        if (existingTagIds.includes(tagId)) {
          continue
        }
        existingTagIds.push(tagId)
        await payload
          .update({
            collection,
            id,
            data: { tags: existingTagIds },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量为 ${updated} 条内容添加标签「#${(tagDoc as { name?: string }).name || tagId}」`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已为 ${updated} 条内容批量添加标签`,
      })
    }

    if (body.action === 'removeTag') {
      const tagId = Number(body.tagId)
      if (!Number.isInteger(tagId) || tagId <= 0) {
        return NextResponse.json({ error: '请选择要移除的标签' }, { status: 400 })
      }
      const tagDoc = await payload
        .findByID({ collection: 'tags', id: tagId, depth: 0, overrideAccess: true })
        .catch(() => null)
      const tagName = (tagDoc as { name?: string } | null)?.name || String(tagId)
      for (const id of ids) {
        const current = (await payload
          .findByID({
            collection,
            id,
            depth: 0,
            select: { tags: true } as never,
            overrideAccess: true,
          })
          .catch(() => null)) as { tags?: Array<number | { id: number }> | null } | null
        if (!current) continue
        const existingTagIds = Array.isArray(current.tags)
          ? current.tags
              .map((t) => (typeof t === 'object' ? Number(t?.id) : Number(t)))
              .filter((n) => Number.isInteger(n) && n > 0)
          : []
        if (!existingTagIds.includes(tagId)) continue
        const nextTagIds = existingTagIds.filter((tid) => tid !== tagId)
        await payload
          .update({
            collection,
            id,
            data: { tags: nextTagIds },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量从 ${updated} 条内容移除标签「#${tagName}」`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已从 ${updated} 条内容批量移除标签「#${tagName}」`,
      })
    }

    if (body.action === 'pin' || body.action === 'unpin') {
      const targetPinned = body.action === 'pin'
      for (const id of ids) {
        await payload
          .update({
            collection,
            id,
            data: { isPinned: targetPinned },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量${targetPinned ? '置顶' : '取消置顶'} ${updated} 条内容`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已批量${targetPinned ? '置顶' : '取消置顶'} ${updated} 条内容`,
      })
    }

    if (body.action === 'delete') {
      for (const id of ids) {
        await payload
          .delete({
            collection,
            id,
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: `批量永久删除 ${updated} 条内容（IDs: ${ids.slice(0, 15).join(', ')}${ids.length > 15 ? '…' : ''}）`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已永久删除 ${updated} 条内容`,
      })
    }

    if (body.action === 'addToSeries') {
      const seriesId = Number(body.seriesId)
      if (!Number.isInteger(seriesId) || seriesId <= 0) {
        return NextResponse.json({ error: '请选择有效专题合集' }, { status: 400 })
      }
      return await withLock(`series:${seriesId}`, async () => {
        const seriesDoc = (await payload
          .findByID({
            collection: 'series',
            id: seriesId,
            depth: 0,
            overrideAccess: true,
          })
          .catch(() => null)) as {
          id: number
          title?: string
          videos?: Array<number | { id?: number }> | null
          galleries?: Array<number | { id?: number }> | null
          articles?: Array<number | { id?: number }> | null
        } | null
        if (!seriesDoc) {
          return NextResponse.json({ error: '所选专题合集不存在' }, { status: 404 })
        }
        const existingRaw = seriesDoc[collection]
        const existingIds = Array.isArray(existingRaw)
          ? existingRaw
              .map((item) => (typeof item === 'object' ? Number(item?.id) : Number(item)))
              .filter((n) => Number.isInteger(n) && n > 0)
          : []
        const existingDocsRes = await payload.find({
          collection,
          where: { id: { in: ids } },
          limit: ids.length,
          pagination: false,
          depth: 0,
          select: {},
          overrideAccess: true,
        })
        const validTargetIds = new Set(
          existingDocsRes.docs.map((d) => Number(d.id)).filter((n) => Number.isInteger(n) && n > 0),
        )
        const mergedIds = [...existingIds]
        let addedCount = 0
        for (const id of ids) {
          if (validTargetIds.has(id) && !mergedIds.includes(id)) {
            mergedIds.push(id)
            addedCount += 1
          }
        }
        const seriesTitle = seriesDoc.title || `专题 #${seriesId}`
        if (addedCount === 0) {
          return NextResponse.json({
            ok: true,
            updated: 0,
            message: `所选内容均已在专题「${seriesTitle}」中`,
          })
        }
        await payload.update({
          collection: 'series',
          id: seriesId,
          data: { [collection]: mergedIds },
          overrideAccess: true,
        })
        invalidateSeriesCache()
        await recordAdminAudit({
          payload,
          operator: user,
          action: 'bulk_content',
          targetType: 'series',
          targetCount: addedCount,
          summary: `将 ${addedCount} 条${collection === 'videos' ? '视频' : collection === 'galleries' ? '图集' : '文章'}批量加入专题「${seriesTitle}」`,
        })
        return NextResponse.json({
          ok: true,
          updated: addedCount,
          message: `已将 ${addedCount} 条内容加入专题「${seriesTitle}」（已自动跳过重复项）`,
        })
      })
    }

    if (body.action === 'setModelName') {
      if (collection !== 'galleries' && collection !== 'videos') {
        return NextResponse.json({ error: '仅图集与视频支持设置出镜模特' }, { status: 400 })
      }
      const nextModelName =
        typeof body.modelName === 'string' ? body.modelName.trim().slice(0, 60) : ''
      for (const id of ids) {
        await payload
          .update({
            collection,
            id,
            data: { modelName: nextModelName || null },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'bulk_content',
        targetType: collection,
        targetCount: updated,
        summary: nextModelName
          ? `批量将 ${updated} 条内容的出镜模特设为「${nextModelName}」`
          : `批量清空 ${updated} 条内容的出镜模特`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: nextModelName
          ? `已将 ${updated} 条内容的出镜模特更新为「${nextModelName}」`
          : `已清空 ${updated} 条内容的出镜模特`,
      })
    }

    return NextResponse.json({ error: '不支持的批量操作类型' }, { status: 400 })
  } catch (err) {
    console.error('[admin/bulk-content] POST error:', err)
    return NextResponse.json({ error: '批量内容操作失败' }, { status: 500 })
  }
}
