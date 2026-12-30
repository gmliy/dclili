import { NextResponse } from 'next/server'
import type { Where } from 'payload'

import { recordAdminAudit } from '@/lib/auditLog'
import { notifyIndexNow } from '@/lib/indexNow'
import { withLock } from '@/lib/lock'
import { getCurrentUser, getPayloadClient, getSiteSettings } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import { invalidateAdminAnalyticsCache } from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { Video } from '@/payload-types'
import { toSlug } from '@/utils/slugify'

type VideoImportRow = {
  title?: string
  videoUrl?: string
  duration?: string
  quality?: '4K' | '1080P' | '720P' | 'HDR'
  description?: string
  modelName?: string
}

const VALID_QUALITIES = new Set(['4K', '1080P', '720P', 'HDR'])

function isValidHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 2048) return false
  try {
    const parsed = new URL(rawUrl)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)
  } catch {
    return false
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
    return NextResponse.json({ error: '仅管理员可执行批量导入' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:bulk-videos', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const body = (((raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}))(await request.json().catch(() => null))) as {
      items?: VideoImportRow[]
      modelName?: string
      accessLevel?: 'public' | 'login' | 'vip'
      status?: 'published' | 'draft'
      categoryId?: number | null
    }

    const defaultModelName = (typeof body.modelName === 'string' ? body.modelName : '').trim().slice(0, 60)

    const items = Array.isArray(body.items) ? body.items : []
    if (items.length === 0) {
      return NextResponse.json({ error: '请至少提供 1 条视频数据' }, { status: 400 })
    }
    if (items.length > 50) {
      return NextResponse.json({ error: '单次批量导入最多支持 50 条视频' }, { status: 400 })
    }

    const accessLevel: 'public' | 'login' | 'vip' =
      body.accessLevel === 'vip' || body.accessLevel === 'login' ? body.accessLevel : 'public'
    const status: 'published' | 'draft' = body.status === 'draft' ? 'draft' : 'published'
    const categoryId = body.categoryId ? Number(body.categoryId) : null

    const [payloadClient, settings] = await Promise.all([getPayloadClient(), getSiteSettings()])
    const duplicateStrategy: 'skip' | 'overwrite' =
      settings.bulkImportDuplicateStrategy === 'overwrite' ? 'overwrite' : 'skip'
    let validCategoryId: number | null = null
    if (categoryId !== null) {
      if (!Number.isInteger(categoryId) || categoryId <= 0) {
        return NextResponse.json({ error: '所选分类参数无效' }, { status: 400 })
      }
      const cat = await payloadClient
        .findByID({ collection: 'categories', id: categoryId, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (!cat) {
        return NextResponse.json({ error: '所选分类不存在或已被删除，请刷新后重试' }, { status: 400 })
      }
      validCategoryId = categoryId
    }

    const { createdCount, updatedCount, skippedCount, failed } = await withLock(`admin:bulk-videos:${user.id}`, async () => {
      const payload = payloadClient

      let created = 0
      let updated = 0
      let skipped = 0
      const failedRows: Array<{ line: number; title: string; reason: string }> = []
      const publishedPaths: string[] = []

      for (let i = 0; i < items.length; i += 1) {
        const row = items[i]
        if (!row || typeof row !== 'object') {
          failedRows.push({ line: i + 1, title: '(无效行)', reason: '数据格式无效' })
          continue
        }
        const title = typeof row.title === 'string' ? row.title.trim() : ''
        const videoUrl = typeof row.videoUrl === 'string' ? row.videoUrl.trim() : ''
        const duration = typeof row.duration === 'string' ? row.duration.trim().slice(0, 20) : ''
        const description = typeof row.description === 'string' ? row.description.trim().slice(0, 1000) : ''
        const rowModelName = (typeof row.modelName === 'string' ? row.modelName.trim().slice(0, 60) : '') || defaultModelName
        const quality =
          row.quality && VALID_QUALITIES.has(row.quality) ? row.quality : '1080P'

        if (title.length < 2 || title.length > 120) {
          failedRows.push({ line: i + 1, title: title || '(空标题)', reason: '标题需在 2-120 字之间' })
          continue
        }
        if (!isValidHttpUrl(videoUrl)) {
          failedRows.push({ line: i + 1, title, reason: '播放地址必须为有效的 http/https 链接' })
          continue
        }

        try {
          const candidateSlug = toSlug(title)
          const duplicateWhere: Where = {
            or: [
              { videoUrl: { equals: videoUrl } },
              { title: { equals: title } },
              ...(candidateSlug ? [{ slug: { equals: candidateSlug } }] : []),
            ],
          }
          const existingRes = await payload.find({
            collection: 'videos',
            where: duplicateWhere,
            sort: '-createdAt',
            limit: 1,
            pagination: false,
            depth: 0,
            select: { slug: true, publishedAt: true } as never,
            overrideAccess: true,
          })
          const existingVideo =
            (existingRes.docs[0] as Pick<Video, 'id' | 'slug' | 'publishedAt'> | undefined) ?? null

          if (existingVideo) {
            if (duplicateStrategy === 'skip') {
              skipped += 1
              continue
            }
            const overwritten = await payload.update({
              collection: 'videos',
              id: existingVideo.id,
              data: {
                title,
                ...(rowModelName ? { modelName: rowModelName } : {}),
                author: user.id,
                videoUrl,
                duration,
                quality,
                description,
                ...(validCategoryId ? { categories: [validCategoryId] } : {}),
                accessLevel,
                status,
                ...(status === 'published' && !existingVideo.publishedAt
                  ? { publishedAt: new Date().toISOString() }
                  : {}),
              },
              context: { skipIndexNow: true },
              overrideAccess: true,
            })
            if (status === 'published' && overwritten?.slug) {
              publishedPaths.push(`/videos/${encodeURIComponent(String(overwritten.slug))}`)
            }
            updated += 1
            continue
          }

          const createdDoc = await payload.create({
            collection: 'videos',
            data: {
              title,
              slug: '',
              ...(rowModelName ? { modelName: rowModelName } : {}),
              author: user.id,
              videoUrl,
              duration,
              quality,
              description,
              ...(validCategoryId ? { categories: [validCategoryId] } : {}),
              accessLevel,
              status,
              ...(status === 'published' ? { publishedAt: new Date().toISOString() } : {}),
            },
            context: { skipIndexNow: true },
            overrideAccess: true,
          })
          if (status === 'published' && createdDoc?.slug) {
            publishedPaths.push(`/videos/${encodeURIComponent(String(createdDoc.slug))}`)
          }
          created += 1
        } catch (err) {
          console.error(`[admin/bulk-videos] row ${i + 1} failed:`, err)
          failedRows.push({
            line: i + 1,
            title,
            reason: '写入失败，请检查数据格式或稍后重试',
          })
        }
      }

      if (publishedPaths.length > 0) {
        void notifyIndexNow(publishedPaths, payload)
      }

      if (created > 0 || updated > 0 || skipped > 0) {
        invalidateAdminAnalyticsCache()
        await recordAdminAudit({
          payload,
          operator: user,
          action: 'bulk_video_import',
          targetType: 'videos',
          targetCount: created + updated,
          summary: `批量导入视频：新增 ${created} 条、覆盖更新 ${updated} 条、跳过重复 ${skipped} 条、失败 ${failedRows.length} 条（去重策略：${duplicateStrategy}，状态：${status === 'published' ? '已发布' : '草稿'}）`,
        })
      }

      return { createdCount: created, updatedCount: updated, skippedCount: skipped, failed: failedRows }
    })

    return NextResponse.json({
      ok: true,
      createdCount,
      updatedCount,
      skippedCount,
      strategy: duplicateStrategy,
      failed,
    })
  } catch (err) {
    console.error('[admin/bulk-videos] error:', err)
    return NextResponse.json({ error: '批量导入视频失败，请稍后重试' }, { status: 500 })
  }
}
