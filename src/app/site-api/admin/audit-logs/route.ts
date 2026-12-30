import { NextResponse } from 'next/server'
import type { Where } from 'payload'

import { getCurrentUser, getPayloadClient } from '@/lib/payload'
import { checkRateLimit, rateLimitExceededResponse } from '@/lib/rateLimit'
import type { AdminAuditLog } from '@/payload-types'

export const dynamic = 'force-dynamic'

const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: '请先登录管理员账号' }, { status: 401, headers: ADMIN_NO_STORE_HEADERS })
  }
  if (user.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看操作日志' }, { status: 403, headers: ADMIN_NO_STORE_HEADERS })
  }

  const rate = checkRateLimit(request, 'admin:audit-logs:get', {
    limit: 60,
    windowMs: 10 * 60 * 1000,
    keySuffix: `u:${user.id}`,
  })
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds)
  }

  try {
    const url = new URL(request.url)
    const actionFilter = (url.searchParams.get('action') || '').trim().slice(0, 80)
    const keyword = (url.searchParams.get('q') || '').trim().slice(0, 100)
    const startDate = (url.searchParams.get('startDate') || '').trim()
    const endDate = (url.searchParams.get('endDate') || '').trim()
    const page = Math.max(1, Number(url.searchParams.get('page') || 1) || 1)
    const limit = Math.min(50, Math.max(10, Number(url.searchParams.get('limit') || 25) || 25))

    const conditions: Where[] = []
    if (actionFilter) {
      conditions.push({ action: { equals: actionFilter } })
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      const startIso = new Date(`${startDate}T00:00:00+08:00`).toISOString()
      conditions.push({ createdAt: { greater_than_equal: startIso } })
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      const endIso = new Date(`${endDate}T23:59:59.999+08:00`).toISOString()
      conditions.push({ createdAt: { less_than_equal: endIso } })
    }
    if (keyword) {
      conditions.push({
        or: [
          { summary: { contains: keyword } },
          { operatorEmail: { contains: keyword } },
          { details: { contains: keyword } },
        ],
      })
    }
    const where: Where | undefined =
      conditions.length > 1 ? { and: conditions } : conditions.length === 1 ? conditions[0] : undefined

    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'admin-audit-logs',
      ...(where ? { where } : {}),
      sort: '-createdAt',
      page,
      limit,
      depth: 0,
      overrideAccess: true,
    })

    const items = (res.docs as AdminAuditLog[]).map((doc) => ({
      id: doc.id,
      action: doc.action,
      operatorEmail: doc.operatorEmail || 'admin',
      targetType: doc.targetType || '',
      targetCount: typeof doc.targetCount === 'number' ? doc.targetCount : 1,
      summary: doc.summary,
      details: doc.details || '',
      createdAt: doc.createdAt,
    }))

    return NextResponse.json(
      {
        ok: true,
        items,
        page: res.page || 1,
        totalPages: res.totalPages || 1,
        totalDocs: res.totalDocs || 0,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[admin/audit-logs] 读取失败:', err)
    return NextResponse.json({ error: '读取操作日志失败，请稍后重试' }, { status: 500, headers: ADMIN_NO_STORE_HEADERS })
  }
}
