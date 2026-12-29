import { NextResponse } from 'next/server'

import { recordAdminAudit } from '@/lib/auditLog'
import { withLock } from '@/lib/lock'
import { formatDateTime, getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import {
  invalidateAdminAnalyticsCache,
  invalidateContentListCache,
  invalidateTaxonomyStatsCache,
} from '@/lib/runtimeCache'
import { forbiddenOriginResponse, isSameOriginRequest } from '@/lib/security'
import type { TargetCollection } from '@/payload-types'

export const dynamic = 'force-dynamic'

const VALID_TYPES: TargetCollection[] = ['videos', 'galleries', 'articles']

type ScheduleItemInput = {
  type?: TargetCollection
  id?: number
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
    return NextResponse.json({ error: '仅管理员可执行排期调整' }, { status: 403 })
  }

  const rate = checkRateLimit(request, 'admin:schedule-action', {
    limit: 30,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  return withLock('admin:schedule-action', async () => {
  try {
    const rawBody = await request.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求体格式无效' }, { status: 400 })
    }

    const body = rawBody as {
      action?: 'publish_now' | 'shift_days' | 'set_date'
      items?: ScheduleItemInput[]
      days?: number
      targetIso?: string
    }

    const items = (Array.isArray(body.items) ? body.items : [])
      .filter(
        (it): it is { type: TargetCollection; id: number } =>
          Boolean(it && it.type && VALID_TYPES.includes(it.type) && Number.isInteger(Number(it.id)) && Number(it.id) > 0),
      )
      .slice(0, 50)
      .map((it) => ({ type: it.type, id: Number(it.id) }))

    if (items.length === 0) {
      return NextResponse.json({ error: '请先选择至少一条排期内容' }, { status: 400 })
    }

    const payload = await getPayloadClient()
    const nowIso = new Date().toISOString()
    let updated = 0

    if (body.action === 'publish_now') {
      for (const item of items) {
        await payload
          .update({
            collection: item.type,
            id: item.id,
            data: { status: 'published', publishedAt: nowIso },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      invalidateContentListCache()
      invalidateTaxonomyStatsCache()
      invalidateAdminAnalyticsCache()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'schedule_action',
        targetType: 'mixed',
        targetCount: updated,
        summary: `立即发布 ${updated} 条定时排期内容`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已立即发布 ${updated} 条定时排期内容`,
      })
    }

    if (body.action === 'shift_days') {
      const days = Number(body.days)
      if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) {
        return NextResponse.json({ error: '顺延天数需在 -365 到 365 之间且不为 0' }, { status: 400 })
      }
      const deltaMs = days * 24 * 60 * 60 * 1000
      for (const item of items) {
        const doc = (await payload
          .findByID({
            collection: item.type,
            id: item.id,
            depth: 0,
            select: { publishedAt: true } as never,
            overrideAccess: true,
          })
          .catch(() => null)) as { publishedAt?: string | null } | null
        const baseMs = doc?.publishedAt ? new Date(doc.publishedAt).getTime() : Date.now()
        const nextIso = new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) + deltaMs).toISOString()
        await payload
          .update({
            collection: item.type,
            id: item.id,
            data: { publishedAt: nextIso },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      invalidateContentListCache()
      invalidateTaxonomyStatsCache()
      invalidateAdminAnalyticsCache()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'schedule_action',
        targetType: 'mixed',
        targetCount: updated,
        summary: `将 ${updated} 条排期${days > 0 ? `顺延 ${days} 天` : `提前 ${Math.abs(days)} 天`}`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已将 ${updated} 条排期${days > 0 ? `顺延 ${days} 天` : `提前 ${Math.abs(days)} 天`}`,
      })
    }

    if (body.action === 'set_date') {
      const rawTargetIso = typeof body.targetIso === 'string' ? body.targetIso.trim() : ''
      const parsed = rawTargetIso && rawTargetIso.length <= 64 ? new Date(rawTargetIso) : null
      if (!parsed || !Number.isFinite(parsed.getTime())) {
        return NextResponse.json({ error: '请输入有效的目标发布时间' }, { status: 400 })
      }
      const nextIso = parsed.toISOString()
      for (const item of items) {
        await payload
          .update({
            collection: item.type,
            id: item.id,
            data: { status: 'published', publishedAt: nextIso },
            overrideAccess: true,
          })
          .then(() => {
            updated += 1
          })
          .catch(() => {})
      }
      invalidateContentListCache()
      invalidateTaxonomyStatsCache()
      invalidateAdminAnalyticsCache()
      await recordAdminAudit({
        payload,
        operator: user,
        action: 'schedule_action',
        targetType: 'mixed',
        targetCount: updated,
        summary: `将 ${updated} 条排期统一调整至 ${formatDateTime(nextIso)}`,
      })
      return NextResponse.json({
        ok: true,
        updated,
        message: `已将 ${updated} 条排期统一调整至 ${formatDateTime(nextIso)}`,
      })
    }

    return NextResponse.json({ error: '不支持的排期操作类型' }, { status: 400 })
  } catch (err) {
    console.error('[admin/schedule-action] error:', err)
    return NextResponse.json({ error: '排期调整失败，请稍后重试' }, { status: 500 })
  }
  })
}
